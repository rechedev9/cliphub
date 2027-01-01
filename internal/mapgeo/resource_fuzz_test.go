package mapgeo

import "testing"

func FuzzResource(f *testing.F) {
	for _, method := range []uint32{kv3Uncompressed, kv3LZ4, kv3Zstd} {
		f.Add(samplePhysics(method))
		w := &kv3Writer{lz4Split: 16}
		w.value(map[string]any{"name": "world", "floats": []float32{1, 2}, "aux": auxBytes{4, 5}, "blobs": []any{[]byte("vertex-data-vertex-data"), []byte("x")}})
		f.Add(buildResource(map[string][]byte{"DATA": w.finish(method)}))
	}
	f.Add(buildResource(map[string][]byte{"MVTX": vbibBlock([]float32{0, 0, 0, 1, 0, 0, 0, 1, 0}, []uint16{0, 1, 2})}))
	f.Add(sampleModel(map[string]any{}))
	f.Fuzz(func(t *testing.T, resource []byte) {
		if len(resource) > 1<<16 {
			return
		}
		if tris, err := physicsTriangles(resource); err == nil {
			_ = playableTriangles(tris, nil)
		}
		_, _ = ModelDrawCalls(resource)
		_, _ = parseEntityLump(resource)
		_, _ = ParseMaterial("damaged", resource)
		_, _ = ReadTexture(resource, 256)
		blocks, err := ResourceBlocks(resource)
		if err != nil {
			return
		}
		for _, block := range blocks {
			_, _ = DecodeKV3(block)
			_, _, _ = readVBIB(block)
		}
	})
}
