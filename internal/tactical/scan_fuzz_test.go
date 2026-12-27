package tactical

import (
	"bytes"
	"context"
	"encoding/binary"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/rechedev9/demo-parser-rsn/pkg/demoinfocs/msg"
)

func demoFrame(f *testing.F, command msg.EDemoCommands, tick uint64, m proto.Message) []byte {
	f.Helper()
	body, err := proto.Marshal(m)
	if err != nil {
		f.Fatal(err)
	}
	frame := binary.AppendUvarint(nil, uint64(command))
	frame = binary.AppendUvarint(frame, tick)
	frame = binary.AppendUvarint(frame, uint64(len(body)))
	return append(frame, body...)
}

func FuzzScanReader(f *testing.F) {
	demo := append([]byte("PBDEMS2\x00"), make([]byte, 8)...)
	demo = append(demo, demoFrame(f, msg.EDemoCommands_DEM_FileHeader, 0, &msg.CDemoFileHeader{
		DemoFileStamp: proto.String("PBDEMS2\x00"), MapName: proto.String("de_mirage"), ServerName: proto.String("test"),
	})...)
	demo = append(demo, demoFrame(f, msg.EDemoCommands_DEM_Packet, 1, &msg.CDemoPacket{Data: []byte{0x04, 0x08, 0x01}})...)
	demo = append(demo, demoFrame(f, msg.EDemoCommands_DEM_Stop, 2, &msg.CDemoStop{})...)
	f.Add(append(demo, make([]byte, 4096)...))
	f.Add([]byte("HL2DEMO\x00"))
	f.Fuzz(func(t *testing.T, demo []byte) {
		ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
		defer cancel()
		_, _ = ScanReader(ctx, bytes.NewReader(demo), Options{})
		if ctx.Err() != nil {
			t.Fatalf("a %d-byte demo is still being read after 20 s", len(demo))
		}
	})
}
