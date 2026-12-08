package secretbox

type Sealer interface {
	Protect(plaintext, entropy []byte) ([]byte, error)
	Unprotect(ciphertext, entropy []byte) ([]byte, error)
}

func DefaultSealer() Sealer {
	return newPlatformSealer()
}
