CREATE TABLE ai_usage (
  owner_id uuid NOT NULL,
  turn_id uuid NOT NULL,
  day_ist date NOT NULL,
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  micro_usd integer NOT NULL CHECK (micro_usd > 0),
  settled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (owner_id, turn_id),
  FOREIGN KEY (owner_id, turn_id) REFERENCES chat_turns(owner_id, turn_id)
);
CREATE INDEX ai_usage_day ON ai_usage(day_ist, owner_id);
