package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

func readReceipts(path string) (map[string]time.Time, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]time.Time{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("answer receipts %s: %w", filepath.Base(path), err)
	}
	var receipts map[string]time.Time
	if err = json.Unmarshal(data, &receipts); err != nil {
		return nil, fmt.Errorf("answer receipts %s: %w", filepath.Base(path), err)
	}
	if receipts == nil {
		receipts = map[string]time.Time{}
	}
	return receipts, nil
}
func (r *Reader) loadReceipts() error {
	if r.receiptPath == "" {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	receipts, err := readReceipts(r.receiptPath)
	if err != nil {
		return err
	}
	r.accepted = receipts
	if r.readPath != "" {
		if r.reads, err = readReceipts(r.readPath); err != nil {
			return err
		}
	}
	return nil
}
func receiptID(home, lane, key string) string {
	return home + "\x00" + lane + "\x00" + key
}
func (r *Reader) acknowledge(home, lane, key string, asked time.Time) error {
	if asked.IsZero() {
		return nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	id := receiptID(home, lane, key)
	if r.accepted == nil {
		r.accepted = map[string]time.Time{}
	}
	r.accepted[id] = asked
	if r.receiptPath == "" {
		return nil
	}
	receipts, err := storeReceipt(r.receiptPath, id, asked)
	if err != nil {
		return err
	}
	r.accepted = receipts
	return nil
}

// storeReceipt adds one receipt to the file at path under a file lock and returns every receipt it now holds.
func storeReceipt(path, id string, at time.Time) (map[string]time.Time, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	lock, err := os.OpenFile(path+".lock", os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	defer lock.Close()
	if err = syscall.Flock(int(lock.Fd()), syscall.LOCK_EX); err != nil {
		return nil, err
	}
	defer syscall.Flock(int(lock.Fd()), syscall.LOCK_UN)
	receipts, err := readReceipts(path)
	if err != nil {
		return nil, err
	}
	receipts[id] = at
	if err = writePrivateJSON(path, receipts); err != nil {
		return nil, err
	}
	return receipts, nil
}
