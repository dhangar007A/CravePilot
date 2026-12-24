CREATE TABLE group_invites (
  owner_id uuid PRIMARY KEY,
  restaurant_id text NOT NULL,
  digest text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id,restaurant_id) REFERENCES carts(owner_id,restaurant_id)
);
