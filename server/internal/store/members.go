package store

import "context"

type Member struct {
	UserID string `json:"userId"`
	Email  string `json:"email"`
	Name   string `json:"name"`
	Role   string `json:"role"`
}

func (s *Store) ListMembers(ctx context.Context, projectID string) ([]Member, error) {
	rows, err := s.pool.Query(ctx, `SELECT m.user_id,COALESCE(u.email,''),COALESCE(u.name,''),m.role FROM project_members m JOIN "user" u ON u.id=m.user_id WHERE project_id=$1::uuid ORDER BY u.email`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Member{}
	for rows.Next() {
		var m Member
		if err := rows.Scan(&m.UserID, &m.Email, &m.Name, &m.Role); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}
func (s *Store) PutMember(ctx context.Context, projectID, ownerID, email, role string) error {
	tag, err := s.pool.Exec(ctx, `INSERT INTO project_members(project_id,user_id,role)
 SELECT $1::uuid,id,$4 FROM "user" WHERE lower(email)=lower($3) AND "emailVerified" IS NOT NULL AND id<>$2
 ON CONFLICT(project_id,user_id) DO UPDATE SET role=EXCLUDED.role`, projectID, ownerID, email, role)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return PolicyError("VERIFIED_MEMBER_NOT_FOUND")
	}
	return nil
}
func (s *Store) RemoveMember(ctx context.Context, projectID, userID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM project_members WHERE project_id=$1::uuid AND user_id=$2`, projectID, userID)
	return err
}
func (s *Store) SetFavorite(ctx context.Context, projectID, userID string, value bool) error {
	if value {
		_, err := s.pool.Exec(ctx, `INSERT INTO project_favorites(project_id,user_id) VALUES($1::uuid,$2) ON CONFLICT DO NOTHING`, projectID, userID)
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM project_favorites WHERE project_id=$1::uuid AND user_id=$2`, projectID, userID)
	return err
}
