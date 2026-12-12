package parallax

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

type asset struct{ url, sha, name string }

var assets = []asset{
	{"https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip", "009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b", ""},
	{"https://files.pythonhosted.org/packages/c5/31/7fc6239c12bce7e931463251cca4426c465e1876ba3cc785402ef4dd8f4e/numpy-2.4.6-cp311-cp311-win_amd64.whl", "1e254a00cdf42b1e4d5b3d68d33af63268d41340d8885df2ab6470f2e1500147", ""},
	{"https://files.pythonhosted.org/packages/26/d1/a52c8d8e1cecf86725930170dfba1c7c1f59674ac8f131e96583aa41433d/opencv_python_headless-5.1.0.95-cp37-abi3-win_amd64.whl", "2fd11ce2e88feb28869ad5762a31546ce0062e7c55c130c425ccd3918a19e4fa", ""},
	{"https://files.pythonhosted.org/packages/7d/f6/6e2d96413e4c9dbec12ea584d9e646d602877d4cce3ea669099f959deac6/pillow-13.0.0-cp311-cp311-win_amd64.whl", "d7710eb676e9bb68965cb045be0d333b4c0d7f9dfbaa7fbf121385b1588683d3", ""},
	{"https://files.pythonhosted.org/packages/be/90/99566dc6398028e7691a5b12720fd85f757a0901818b84599d28abb3f085/onnxruntime_directml-1.24.4-cp311-cp311-win_amd64.whl", "96642a787e5a6f33bf043521c0f06eb1eb663f6b830e5862a2026d03f9c90543", ""},
	{"https://files.pythonhosted.org/packages/ba/7b/5504f91c9c2733f693d7759e50ede5d27119d4da7e5836c46d3b5ff81d56/packaging-26.4-py3-none-any.whl", "81383611a09c1bc0b08b76e0fd5829d7c6824c65b27a6aee339da133f4233ea2", ""},
	{"https://huggingface.co/onnx-community/depth-anything-v2-small-ONNX/resolve/c3b67641fd837b2368757101311e5d21e511441e/onnx/model.onnx", "345f249eda90f33e0548890f2fe1e89662c1dbb5a8b7c10a50492558f65e85a3", "model.onnx"},
	{"https://huggingface.co/onnx-community/depth-anything-v2-small-ONNX/resolve/c3b67641fd837b2368757101311e5d21e511441e/onnx/model.onnx_data", "c4fba31e921953367d8c5348b92296b2bf41f9cef9745ffaca01e2b1653e6d08", "model.onnx_data"},
}

func runtimeDir(ctx context.Context) (string, error) {
	if runtime.GOOS != "windows" || runtime.GOARCH != "amd64" {
		return "", fmt.Errorf("Parallax requiere Windows x64")
	}
	root, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return install(ctx, filepath.Join(root, "ClipHub", "Parallax"))
}

func install(ctx context.Context, root string) (string, error) {
	digest := sha256.New()
	for _, a := range assets {
		io.WriteString(digest, a.sha)
	}
	dest := filepath.Join(root, fmt.Sprintf("%x", digest.Sum(nil)[:10]))
	ready := func() bool { _, err := os.Stat(filepath.Join(dest, "python.exe")); return err == nil }
	if ready() {
		return dest, nil
	}
	if err := os.MkdirAll(root, 0700); err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp(root, "setup-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(dir)
	for _, a := range assets {
		if err := a.install(ctx, dir); err != nil {
			return "", fmt.Errorf("Parallax: no se pudo preparar %s. Comprueba la conexión y vuelve a intentar: %w", filepath.Base(a.url), err)
		}
	}
	if err = os.Rename(dir, dest); err != nil && !ready() {
		return "", err
	}
	return dest, nil
}

func (a asset) install(ctx context.Context, dir string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.url, nil)
	if err != nil {
		return err
	}
	client := http.Client{Timeout: 5 * time.Minute}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %d", res.StatusCode)
	}
	path := filepath.Join(dir, "asset.part")
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), io.LimitReader(res.Body, 128<<20))
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if fmt.Sprintf("%x", h.Sum(nil)) != a.sha {
		return fmt.Errorf("SHA-256 incorrecto")
	}
	if a.name != "" {
		return os.Rename(path, filepath.Join(dir, a.name))
	}
	if err := unpack(dir, path); err != nil {
		return err
	}
	return os.Remove(path)
}

func unpack(dir, path string) error {
	z, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer z.Close()
	for _, entry := range z.File {
		if entry.FileInfo().IsDir() {
			continue
		}
		name := filepath.FromSlash(entry.Name)
		if !filepath.IsLocal(name) || !entry.Mode().IsRegular() {
			return fmt.Errorf("ruta de archivo no válida")
		}
		dest := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			return err
		}
		if err := extract(entry, dest); err != nil {
			return err
		}
	}
	return nil
}

func extract(entry *zip.File, dest string) error {
	src, err := entry.Open()
	if err != nil {
		return err
	}
	defer src.Close()
	f, err := os.OpenFile(dest, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, io.LimitReader(src, 256<<20))
	closeErr := f.Close()
	if err != nil {
		return err
	}
	return closeErr
}
