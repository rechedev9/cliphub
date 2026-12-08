package voicecomms

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"sort"
	"strconv"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/storage"
)

const TeamSpeakExtractorVersion = "teamspeak-v1"

type TeamSpeakTrack struct {
	Track      int
	SteamID64  string
	Label      string
	Path       string
	DurationMS int64
	Speech     [][2]int64
}

type TeamSpeakInput struct {
	JobID    uuid.UUID
	DemoHash string
	Target   string
	Tickrate int
	OffsetMS int64
	Tracks   []TeamSpeakTrack
	FFmpeg   string
}

func EnsureTeamSpeakStored(ctx context.Context, store storage.Storage, in TeamSpeakInput) (StoredExtraction, error) {
	if store == nil {
		return StoredExtraction{}, fmt.Errorf("storage is required")
	}
	if len(in.Tracks) == 0 {
		return StoredExtraction{}, fmt.Errorf("teamspeak fallback requires at least one track")
	}
	rate := in.Tickrate
	if rate <= 0 {
		rate = 64
	}
	h := sha256.New()
	_, _ = fmt.Fprintf(h, "%s\n%s\n%s\n%d\n%d\n", in.DemoHash, in.Target, TeamSpeakExtractorVersion, rate, in.OffsetMS)
	for _, t := range in.Tracks {
		sum, err := fileSHA256(t.Path)
		if err != nil {
			return StoredExtraction{}, err
		}
		_, _ = fmt.Fprintf(h, "%d:%s:%s:%s\n", t.Track, t.SteamID64, t.Label, sum)
	}
	digest := hex.EncodeToString(h.Sum(nil))
	lock := &extractionLocks[digest[0]%64]
	lock.Lock()
	defer lock.Unlock()

	prefix, err := artifacts.FullDemoVoicePrefix(in.JobID, digest)
	if err != nil {
		return StoredExtraction{}, err
	}
	key := path.Join(prefix, "extraction.json")
	if r, err := store.Open(key); err == nil {
		var cached StoredExtraction
		decodeErr := json.NewDecoder(io.LimitReader(r, 8<<20)).Decode(&cached)
		closeErr := r.Close()
		if decodeErr != nil {
			return cached, fmt.Errorf("read cached teamspeak index: %w", decodeErr)
		}
		if closeErr != nil {
			return cached, closeErr
		}
		if err := validateStoredVersion(ctx, store, cached, TeamSpeakExtractorVersion); err != nil {
			return cached, err
		}
		return cached, nil
	} else if !storage.IsNotExist(err) {
		return StoredExtraction{}, err
	}

	dir, err := os.MkdirTemp("", "cliphub-full-demo-ts-voice-")
	if err != nil {
		return StoredExtraction{}, err
	}
	defer os.RemoveAll(dir)

	tracks := make([]Track, 0, len(in.Tracks))
	activity := []ActivityRange{}
	stored := StoredExtraction{
		IndexKey:    path.Join(prefix, "voice-index.json"),
		TrackHashes: map[string]string{},
		Result: ExtractionResult{
			Availability:       Available,
			ExtractorVersion:   TeamSpeakExtractorVersion,
			ClockKind:          "ingame_tick",
			UnsupportedFormats: []string{},
			Activity:           activity,
			Index: Index{
				SchemaVersion: SchemaVersion,
				Demo:          in.DemoHash,
				Tickrate:      rate,
				SampleRateHz:  48000,
				Tracks:        tracks,
			},
			Report: Report{
				SchemaVersion: SchemaVersion,
				Demo:          in.DemoHash,
				Tickrate:      rate,
				VoicePresent:  true,
				Format:        FormatOpus,
				SampleRateHz:  48000,
			},
		},
	}

	for i, t := range in.Tracks {
		if err := ctx.Err(); err != nil {
			return stored, err
		}
		localOut := filepath.Join(dir, fmt.Sprintf("ts-%02d.ogg", i))
		if err := alignTeamSpeakTrack(ctx, in.FFmpeg, t.Path, localOut, in.OffsetMS); err != nil {
			return stored, err
		}
		trackKey := path.Join(prefix, fmt.Sprintf("ts-%02d.ogg", i))
		f, err := os.Open(localOut)
		if err != nil {
			return stored, err
		}
		trackDigest := sha256.New()
		putErr := store.Put(trackKey, io.TeeReader(f, trackDigest))
		closeErr := f.Close()
		if putErr != nil {
			return stored, putErr
		}
		if closeErr != nil {
			return stored, closeErr
		}
		stored.TrackHashes[trackKey] = hex.EncodeToString(trackDigest.Sum(nil))
		speakerID := cmp.Or(t.SteamID64, fmt.Sprintf("ts-track-%d", max(1, t.Track)))
		firstTick, lastTick := 0, 0
		for _, span := range t.Speech {
			sTick := msToTick(span[0]+in.OffsetMS, rate)
			eTick := msToTick(span[1]+in.OffsetMS, rate)
			if eTick <= 0 {
				continue
			}
			sTick = max(0, sTick)
			if eTick <= sTick {
				continue
			}
			if firstTick == 0 || sTick < firstTick {
				firstTick = sTick
			}
			if eTick > lastTick {
				lastTick = eTick
			}
			activity = append(activity, ActivityRange{StartTick: sTick, EndTick: eTick})
		}
		stored.Result.Index.Tracks = append(stored.Result.Index.Tracks, Track{
			SteamID64: speakerID,
			Name:      t.Label,
			Path:      trackKey,
			Packets:   max(1, len(t.Speech)),
			FirstTick: firstTick,
			LastTick:  lastTick,
		})
		stored.Result.SelectedPackets += max(1, len(t.Speech))
	}

	sort.Slice(activity, func(i, j int) bool {
		if activity[i].StartTick != activity[j].StartTick {
			return activity[i].StartTick < activity[j].StartTick
		}
		return activity[i].EndTick < activity[j].EndTick
	})
	stored.Result.Activity = activity

	b, err := json.Marshal(stored.Result.Index)
	if err != nil {
		return stored, err
	}
	indexDigest := sha256.Sum256(b)
	stored.IndexHash = hex.EncodeToString(indexDigest[:])
	if err := store.Put(stored.IndexKey, bytes.NewReader(b)); err != nil {
		return stored, err
	}
	b, err = json.Marshal(stored)
	if err != nil {
		return stored, err
	}
	if err := store.Put(key, bytes.NewReader(b)); err != nil {
		return stored, err
	}
	return stored, nil
}

func alignTeamSpeakTrack(ctx context.Context, ffmpeg, srcPath, dstPath string, offsetMS int64) error {
	if ffmpeg == "" {
		if offsetMS != 0 {
			return fmt.Errorf("ffmpeg is required to align teamspeak voice with offset %d ms", offsetMS)
		}
		raw, err := os.ReadFile(srcPath)
		if err != nil {
			return err
		}
		return os.WriteFile(dstPath, raw, 0o600)
	}
	args := []string{"-y", "-nostdin", "-hide_banner", "-v", "error", "-protocol_whitelist", "file,pipe"}
	if offsetMS < 0 {
		args = append(args, "-ss", strconv.FormatFloat(float64(-offsetMS)/1000.0, 'f', 3, 64))
	}
	args = append(args, "-i", srcPath, "-vn")
	if offsetMS > 0 {
		args = append(args, "-af", fmt.Sprintf("adelay=%d:all=1,aresample=48000,aformat=channel_layouts=stereo", offsetMS))
	} else {
		args = append(args, "-af", "aresample=48000,aformat=channel_layouts=stereo")
	}
	args = append(args, "-c:a", "libopus", "-b:a", "64k", "-ar", "48000", "-ac", "2", dstPath)
	cmd := exec.CommandContext(ctx, ffmpeg, args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("align teamspeak track: %w: %s", err, string(out))
	}
	return nil
}

func fileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func msToTick(ms int64, rate int) int {
	return int(math.Round(float64(ms) * float64(rate) / 1000.0))
}
