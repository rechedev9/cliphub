package mapgeo

import (
	"encoding/binary"
	"maps"
	"math"
	"testing"
)

func sampleModel(damage map[string]any) []byte {
	le := binary.LittleEndian
	vertices, indices := make([]byte, 3*20), make([]byte, 6)
	for i := range 3 {
		le.PutUint32(vertices[i*20:], math.Float32bits(float32(i)))
		le.PutUint16(indices[i*2:], uint16(i))
	}
	field := func(name string, format, offset int) map[string]any {
		return map[string]any{"m_pSemanticName": name, "m_nSemanticIndex": 0, "m_Format": format, "m_nOffset": offset}
	}
	position := field("POSITION", dxgiR32G32B32Float, 0)
	normal := field("NORMAL", dxgiR32Uint, 12)
	uv := field("TEXCOORD", dxgiR16G16Float, 16)
	vertex := map[string]any{"m_nElementCount": 3, "m_nElementSizeInBytes": 20, "m_nBlockIndex": 2, "m_inputLayoutFields": []any{position, normal, uv}}
	index := map[string]any{"m_nElementCount": 3, "m_nElementSizeInBytes": 2, "m_nBlockIndex": 3}
	call := map[string]any{"m_nPrimitiveType": "RENDER_PRIM_TRIANGLES", "m_material": "a.vmat", "m_nStartIndex": 0, "m_nIndexCount": 3,
		"m_vertexBuffers": []any{map[string]any{"m_hBuffer": 0, "m_nBindOffsetBytes": 0}}, "m_indexBuffer": map[string]any{"m_hBuffer": 0, "m_nBindOffsetBytes": 0}}
	for name, part := range map[string]map[string]any{"position": position, "normal": normal, "vertex": vertex, "index": index, "call": call} {
		if change, ok := damage[name].(map[string]any); ok {
			maps.Copy(part, change)
		}
	}
	mesh := map[string]any{"m_nMeshIndex": 0, "m_nDataBlock": 1, "m_vertexBuffers": []any{vertex}, "m_indexBuffers": []any{index}}
	return buildResource(map[string][]byte{
		"CTRL": encodeKV3(map[string]any{"embedded_meshes": []any{mesh}}, kv3Uncompressed),
		"MDAT": encodeKV3(map[string]any{"m_sceneObjects": []any{map[string]any{"m_drawCalls": []any{call}}}}, kv3Uncompressed),
		"MVTX": vertices,
		"NIDX": indices,
	})
}

func TestDamagedModelsAreRefused(t *testing.T) {
	calls, err := ModelDrawCalls(sampleModel(map[string]any{}))
	if err != nil || len(calls) != 1 || len(calls[0].Indices) != 3 || len(calls[0].Normals) != 9 || len(calls[0].UVs) != 6 {
		t.Fatalf("calls %+v, error %v", calls, err)
	}
	for name, damage := range map[string]map[string]any{
		"negative zstd size":       {"vertex": map[string]any{"m_nElementCount": -100000, "m_bCompressedZSTD": true}},
		"one byte indices":         {"index": map[string]any{"m_nElementSizeInBytes": 1, "m_nElementCount": 6}, "call": map[string]any{"m_nStartIndex": 3}},
		"position past the stride": {"position": map[string]any{"m_nOffset": 1000}},
		"huge index range":         {"call": map[string]any{"m_nStartIndex": 9.2e18, "m_nIndexCount": 9.2e18}},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := ModelDrawCalls(sampleModel(damage)); err == nil {
				t.Fatal("a damaged model was accepted")
			}
		})
	}
}

func TestADamagedNormalKeepsTheMesh(t *testing.T) {
	calls, err := ModelDrawCalls(sampleModel(map[string]any{"normal": map[string]any{"m_nOffset": -4}}))
	if err != nil || len(calls) != 1 || len(calls[0].Normals) != 0 {
		t.Fatalf("calls %+v, error %v", calls, err)
	}
}

func TestAnEmptyIndexBufferKeepsTheModel(t *testing.T) {
	calls, err := ModelDrawCalls(sampleModel(map[string]any{
		"index": map[string]any{"m_nElementCount": 0, "m_nElementSizeInBytes": 0},
		"call":  map[string]any{"m_nIndexCount": 0},
	}))
	if err != nil || len(calls) != 1 || len(calls[0].Indices) != 0 {
		t.Fatalf("calls %+v, error %v", calls, err)
	}
}
