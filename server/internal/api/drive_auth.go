package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"golang.org/x/oauth2"
	"snapshare/server/internal/auth"
	"snapshare/server/internal/store"
)

const driveReadScope = "https://www.googleapis.com/auth/drive.readonly"

func (s *Server) storedDriveToken(ctx context.Context, userID string) (*oauth2.Token, string, error) {
	row, err := s.Store.DriveCredential(ctx, userID)
	if err != nil {
		return nil, "", err
	}
	if row == nil {
		return nil, "", nil
	}
	plain, err := auth.Unseal(s.Cfg.AuthSecret, "drive:"+userID, row.EncryptedToken)
	if err != nil {
		return nil, "", err
	}
	var token oauth2.Token
	if err := json.Unmarshal(plain, &token); err != nil {
		return nil, "", err
	}
	return &token, row.EncryptedToken, nil
}
func (s *Server) saveDriveConsent(ctx context.Context, userID string, token *oauth2.Token) error {
	scope, _ := token.Extra("scope").(string)
	allowed := false
	for _, item := range strings.Fields(scope) {
		if item == driveReadScope {
			allowed = true
		}
	}
	if !allowed {
		return errors.New("Drive read permission was not granted")
	}
	if token.RefreshToken == "" {
		old, _, err := s.storedDriveToken(ctx, userID)
		if err != nil {
			return err
		}
		if old != nil {
			token.RefreshToken = old.RefreshToken
		}
	}
	if token.RefreshToken == "" {
		return errors.New("Drive offline access was not granted")
	}
	plain, err := json.Marshal(token)
	if err != nil {
		return err
	}
	sealed, err := auth.Seal(s.Cfg.AuthSecret, "drive:"+userID, plain)
	if err != nil {
		return err
	}
	return s.Store.SaveDriveConsent(ctx, userID, sealed)
}

func (s *Server) privateDriveAccess(ctx context.Context, userID string) (string, error) {
	token, previous, err := s.storedDriveToken(ctx, userID)
	if err != nil {
		return "", err
	}
	if token == nil {
		return "", store.PolicyError("DRIVE_CONNECTION_REQUIRED")
	}
	if token.Valid() {
		return token.AccessToken, nil
	}
	fresh, err := s.oauthConfig().TokenSource(ctx, token).Token()
	if err != nil {
		return "", store.PolicyError("DRIVE_RECONNECT_REQUIRED")
	}
	if fresh.RefreshToken == "" {
		fresh.RefreshToken = token.RefreshToken
	}
	plain, err := json.Marshal(fresh)
	if err != nil {
		return "", err
	}
	sealed, err := auth.Seal(s.Cfg.AuthSecret, "drive:"+userID, plain)
	if err != nil {
		return "", err
	}
	updated, err := s.Store.RefreshDriveCredential(ctx, userID, sealed, previous)
	if err != nil {
		return "", err
	}
	if !updated {
		current, _, err := s.storedDriveToken(ctx, userID)
		if err != nil {
			return "", err
		}
		if current != nil && current.Valid() {
			return current.AccessToken, nil
		}
		return "", store.PolicyError("DRIVE_CONNECTION_CHANGED")
	}
	return fresh.AccessToken, nil
}
func (s *Server) handleDriveConnection(w http.ResponseWriter, r *http.Request) {
	id := s.requireSession(w, r)
	if id == "" {
		return
	}
	if r.Method == http.MethodDelete {
		if err := s.Store.DisconnectDrive(r.Context(), id); err != nil {
			internalError(w, "drive.disconnect", err)
			return
		}
		w.WriteHeader(204)
		return
	}
	row, err := s.Store.DriveCredential(r.Context(), id)
	if err != nil {
		internalError(w, "drive.connection", err)
		return
	}
	writeJSON(w, 200, map[string]any{"connected": row != nil})
}
