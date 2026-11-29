package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"errors"
	"strings"
	"syscall/js"

	"github.com/flynn/noise"
	"golang.org/x/crypto/argon2"
)

const fingerprintAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

type client struct {
	handshake     *noise.HandshakeState
	send, receive *noise.CipherState
	binding       []byte
	privateKey    ed25519.PrivateKey
	name          string
}

func fromJS(value js.Value) []byte {
	data := make([]byte, value.Length())
	js.CopyBytesToGo(data, value)
	return data
}

func toJS(data []byte) js.Value {
	value := js.Global().Get("Uint8Array").New(len(data))
	js.CopyBytesToJS(value, data)
	return value
}

func (c *client) operate(args []js.Value) (any, error) {
	switch args[0].String() {
	case "reset":
		clear(c.privateKey)
		*c = client{}
		return nil, nil
	case "derive":
		name := strings.TrimSpace(args[1].String())
		password := fromJS(args[2])
		defer clear(password)
		if len(name) == 0 || len(name) > 96 || len(password) < 16 || len(password) > 512 {
			return nil, errors.New("invalid_identity_input")
		}
		salt := sha256.Sum256([]byte("agora-identity-v1\x00" + name))
		seed := argon2.IDKey(password, salt[:], 3, 64*1024, 1, ed25519.SeedSize)
		defer clear(seed)
		clear(c.privateKey)
		c.privateKey = ed25519.NewKeyFromSeed(seed)
		c.name = name
		return nil, nil
	case "start":
		key := fromJS(args[1])
		digest := sha256.Sum256(key)
		if len(key) != 32 || base32.NewEncoding(fingerprintAlphabet).EncodeToString(digest[:5]) != args[2].String() {
			return nil, errors.New("fingerprint_mismatch")
		}
		handshake, err := noise.NewHandshakeState(noise.Config{
			CipherSuite: noise.NewCipherSuite(noise.DH25519, noise.CipherChaChaPoly, noise.HashSHA256),
			Pattern:     noise.HandshakeNK, Initiator: true, PeerStatic: key,
			Prologue: []byte("agora-chat-v2"),
		})
		if err != nil {
			return nil, err
		}
		first, _, _, err := handshake.WriteMessage(nil, nil)
		if err != nil {
			return nil, err
		}
		c.handshake = handshake
		return toJS(first), nil
	case "finish":
		response := fromJS(args[1])
		if c.handshake == nil || len(response) != 48 {
			return nil, errors.New("invalid_handshake")
		}
		_, send, receive, err := c.handshake.ReadMessage(nil, response)
		if err != nil {
			return nil, errors.New("handshake_rejected")
		}
		c.binding = c.handshake.ChannelBinding()
		c.send, c.receive = send, receive
		c.handshake = nil
		return nil, nil
	case "proof":
		if c.send == nil || len(c.privateKey) != ed25519.PrivateKeySize {
			return nil, errors.New("identity_not_ready")
		}
		challenge := args[1].String()
		kind := "identity"
		if challenge != "" {
			kind = "takeover"
		}
		message := append([]byte("agora-chat-v2/"+kind+"\x00"), c.binding...)
		message = append(message, challenge...)
		message = append(message, c.name...)
		return map[string]any{
			"name":       c.name,
			"public_key": base64.RawURLEncoding.EncodeToString(c.privateKey.Public().(ed25519.PublicKey)),
			"signature":  base64.RawURLEncoding.EncodeToString(ed25519.Sign(c.privateKey, message)),
		}, nil
	case "forget":
		clear(c.privateKey)
		c.privateKey = nil
		c.name = ""
		return nil, nil
	case "encrypt":
		plaintext := fromJS(args[1])
		if c.send == nil || len(plaintext) > noise.MaxMsgLen-16 {
			return nil, errors.New("send_limit")
		}
		data, err := c.send.Encrypt(nil, nil, plaintext)
		if err != nil {
			return nil, err
		}
		return toJS(data), nil
	case "decrypt":
		ciphertext := fromJS(args[1])
		if c.receive == nil || len(ciphertext) > noise.MaxMsgLen {
			return nil, errors.New("invalid_frame")
		}
		data, err := c.receive.Decrypt(nil, nil, ciphertext)
		if err != nil {
			return nil, errors.New("integrity_failed")
		}
		return toJS(data), nil
	}
	return nil, errors.New("unknown crypto operation")
}

func main() {
	var state client
	dispatch := js.FuncOf(func(_ js.Value, args []js.Value) any {
		result, err := state.operate(args)
		if err != nil {
			return map[string]any{"error": err.Error()}
		}
		return map[string]any{"value": result}
	})
	js.Global().Set("agoraCrypto", dispatch)
	select {}
}
