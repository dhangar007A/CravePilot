ALTER TABLE challenges ADD COLUMN card_id uuid;
CREATE TABLE conversations (
  owner_id uuid PRIMARY KEY REFERENCES users,
  id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  state jsonb NOT NULL DEFAULT '{}',
  busy_until timestamptz, active_turn uuid
);
CREATE TABLE chat_turns (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES conversations(owner_id),
  turn_id uuid NOT NULL, message text NOT NULL, result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id, turn_id)
);
CREATE INDEX chat_history ON chat_turns(owner_id,seq DESC);
