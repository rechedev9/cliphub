package sharepkg

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

func FuzzPackage(f *testing.F) {
	m := testManifest()
	id := uuid.MustParse("6f0b6f1e-6f5c-4a83-9a55-0a4c1b7f3a10")
	m.Matches[0].Match.ID = id
	m.Report.MatchIDs = []uuid.UUID{id}
	m.Annotations[0].MatchID = id
	manifest, err := json.Marshal(m)
	if err != nil {
		f.Fatal(err)
	}
	valid := buildMatchFixture(f)
	f.Add(manifest, valid.doc, valid.blob)
	f.Fuzz(func(t *testing.T, manifest, document, positions []byte) {
		var buf bytes.Buffer
		zw := zip.NewWriter(&buf)
		for _, entry := range []struct {
			name string
			data []byte
		}{{manifestName, manifest}, {documentName(id), document}, {positionsName(id), positions}} {
			w, err := zw.CreateHeader(&zip.FileHeader{Name: entry.name, Method: zip.Store})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := w.Write(entry.data); err != nil {
				t.Fatal(err)
			}
		}
		if err := zw.Close(); err != nil {
			t.Fatal(err)
		}
		pkg, err := Open(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
		if err != nil {
			return
		}
		data, err := pkg.Match(id)
		if err != nil {
			return
		}
		header, err := tacticalplan.DecodeHeader(data.Positions)
		if err != nil {
			t.Fatalf("an accepted package has an unreadable position header: %v", err)
		}
		for _, o := range data.Document.Positions.RoundOffsets {
			if _, err := tacticalplan.DecodeFrames(data.Positions, o.ByteOffset, o.FrameCount, header); err != nil {
				continue
			}
		}
	})
}
