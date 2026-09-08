package store

import (
	"context"
	"encoding/json"
)

func (s *Store) ExportAccount(ctx context.Context, userID string) (json.RawMessage, error) {
	var data []byte
	err := s.pool.QueryRow(ctx, `SELECT jsonb_build_object(
 'user',(SELECT jsonb_build_object('id',id,'name',name,'email',email,'image',image,'notificationsEnabled',notifications_enabled) FROM "user" WHERE id=$1),
 'projects',COALESCE((SELECT jsonb_agg(to_jsonb(p)-'resource_key') FROM projects p WHERE user_id=$1),'[]'),
 'codes',COALESCE((SELECT jsonb_agg(to_jsonb(c)-'code') FROM share_codes c JOIN projects p ON p.id=c.project_id WHERE p.user_id=$1),'[]'),
 'selections',COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM selections s JOIN projects p ON p.id=s.project_id WHERE p.user_id=$1),'[]'),
 'memberships',COALESCE((SELECT jsonb_agg(to_jsonb(m)) FROM project_members m WHERE m.user_id=$1 OR m.project_id IN(SELECT id FROM projects WHERE user_id=$1)),'[]'),
 'history',COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM project_events e JOIN projects p ON p.id=e.project_id WHERE p.user_id=$1),'[]'))`, userID).Scan(&data)
	return data, err
}

func (s *Store) DeleteAccount(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM "user" WHERE id=$1`, userID)
	return err
}

type Notifications struct {
	Enabled bool            `json:"enabled"`
	Events  json.RawMessage `json:"events"`
}

func (s *Store) Notifications(ctx context.Context, userID string) (*Notifications, error) {
	var n Notifications
	err := s.pool.QueryRow(ctx, `SELECT notifications_enabled,COALESCE((SELECT jsonb_agg(x ORDER BY id DESC) FROM (
 SELECT e.id,e.project_id AS "projectId",p.title,e.created_at AS "createdAt",e.created_at>u.notifications_read_at AS unread,
 COALESCE(NULLIF(c.memo,''),'수신자 '||left(c.id::text,8)) AS recipient
 FROM project_events e JOIN projects p ON p.id=e.project_id LEFT JOIN share_codes c ON c.id=e.code_id
 WHERE p.user_id=u.id AND e.kind='submitted' ORDER BY e.id DESC LIMIT 50) x),'[]')
 FROM "user" u WHERE id=$1`, userID).Scan(&n.Enabled, &n.Events)
	return &n, err
}
func (s *Store) UpdateNotifications(ctx context.Context, userID string, enabled *bool, read bool) error {
	_, err := s.pool.Exec(ctx, `UPDATE "user" SET notifications_enabled=COALESCE($2,notifications_enabled),notifications_read_at=CASE WHEN $3 THEN now() ELSE notifications_read_at END WHERE id=$1`, userID, enabled, read)
	return err
}

func (s *Store) ProjectEvents(ctx context.Context, projectID string, codeID ...string) (json.RawMessage, error) {
	var data []byte
	var recipient *string
	if len(codeID) > 0 {
		recipient = &codeID[0]
	}
	err := s.pool.QueryRow(ctx, `SELECT COALESCE(jsonb_agg(x ORDER BY id DESC),'[]') FROM (SELECT id,code_id AS "codeId",kind,detail,created_at AS "createdAt" FROM project_events WHERE project_id=$1::uuid AND ($2::uuid IS NULL OR code_id=$2::uuid) ORDER BY id DESC LIMIT 100) x`, projectID, recipient).Scan(&data)
	return data, err
}
