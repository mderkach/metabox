package cert

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
)

// LoadPair serves a certificate the owner already has, such as one issued for
// LuCI by acme.sh or their own authority, instead of the daemon root. The files are
// read once: a renewed pair is picked up by a daemon restart.
func LoadPair(certPath, keyPath string) (*tls.Config, error) {
	pair, err := tls.LoadX509KeyPair(certPath, keyPath)
	if err != nil {
		return nil, fmt.Errorf("certificate %s: %w", certPath, err)
	}

	return &tls.Config{
		MinVersion:   tls.VersionTLS12,
		NextProtos:   []string{"http/1.1"},
		Certificates: []tls.Certificate{pair},
	}, nil
}

// PairMetadata extracts leaf certificate metadata from an owner-supplied key pair.
func PairMetadata(pair tls.Certificate) (Metadata, error) {
	leaf := pair.Leaf
	if leaf == nil {
		if len(pair.Certificate) == 0 {
			return Metadata{}, errors.New("certificate chain is empty")
		}

		var err error
		leaf, err = x509.ParseCertificate(pair.Certificate[0])
		if err != nil {
			return Metadata{}, fmt.Errorf("parse leaf certificate: %w", err)
		}
	}

	return Metadata{
		Hosts:     certHosts(leaf),
		ExpiresAt: leaf.NotAfter.UTC(),
	}, nil
}
