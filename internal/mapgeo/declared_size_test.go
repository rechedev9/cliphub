package mapgeo

import (
	"bytes"
	"encoding/binary"
	"runtime"
	"testing"
)

func allocatedBytes(run func()) uint64 {
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	run()
	runtime.ReadMemStats(&after)
	return after.TotalAlloc - before.TotalAlloc
}

func TestDeclaredSizesDoNotOutgrowTheFile(t *testing.T) {
	const blocksAt, blobBytesAt, uncompressed1At = 56, 60, 72
	for name, tc := range map[string]struct {
		method uint32
		at     int

		blobLength bool
	}{
		"blob count":     {method: kv3Uncompressed, at: blocksAt},
		"lz4 buffer":     {method: kv3LZ4, at: uncompressed1At},
		"zstd buffer":    {method: kv3Zstd, at: uncompressed1At},
		"lz4 blob bytes": {method: kv3LZ4, at: blobBytesAt, blobLength: true},
	} {
		t.Run(name, func(t *testing.T) {
			block := encodeKV3(map[string]any{"a": []byte("blob")}, tc.method)
			if _, err := decodeKV3(block); err != nil {
				t.Fatal(err)
			}
			binary.LittleEndian.PutUint32(block[tc.at:], 256<<20)
			if tc.blobLength {
				at := bytes.LastIndex(block, []byte{4, 0, 0, 0, 0x00, 0xdd, 0xee, 0xff})
				if at < 0 {
					t.Fatal("no blob length in the block")
				}
				binary.LittleEndian.PutUint32(block[at:], 256<<20)
			}
			used := allocatedBytes(func() {
				if _, err := decodeKV3(block); err == nil {
					t.Error("a damaged size was accepted")
				}
			})
			if used > 64<<20 {
				t.Errorf("%d bytes of KV3 allocated %d MB", len(block), used>>20)
			}
		})
	}
	t.Run("lz4 block", func(t *testing.T) {
		used := allocatedBytes(func() {
			if _, err := DecodeLZ4([]byte{0x10, 'a'}, 1<<30); err == nil {
				t.Error("a damaged size was accepted")
			}
		})
		if used > 64<<20 {
			t.Errorf("allocated %d MB", used>>20)
		}
	})
}

func TestDecodersAcceptTheStrongestCompression(t *testing.T) {
	zeros := make([]byte, 64<<20)
	out, err := zstdDecode(compress(zeros, kv3Zstd), len(zeros))
	if err != nil || len(out) != len(zeros) {
		t.Fatalf("%d bytes, error %v", len(out), err)
	}
	const run = 1 << 20
	block := []byte{0x1f, 0, 1, 0}
	for range (run - 20) / 255 {
		block = append(block, 255)
	}
	block = append(block, byte((run-20)%255))
	if out, err := DecodeLZ4(block, run); err != nil || len(out) != run {
		t.Fatalf("%d bytes, error %v", len(out), err)
	}
}
