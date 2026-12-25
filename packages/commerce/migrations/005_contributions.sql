-- A serving belongs to a live cart, independent of invitation rotation.
CREATE TABLE group_servings (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES carts(owner_id) ON DELETE CASCADE,
  guest_id uuid NOT NULL REFERENCES users,
  alias text NOT NULL CHECK (length(alias) BETWEEN 1 AND 30),
  dish_id text NOT NULL REFERENCES dishes,
  CHECK (owner_id <> guest_id)
);
CREATE INDEX group_servings_cart ON group_servings(owner_id,dish_id,seq);
CREATE INDEX group_servings_guest ON group_servings(owner_id,guest_id);

CREATE TABLE forgotten_orders (
  order_id uuid PRIMARY KEY REFERENCES orders ON DELETE CASCADE
);
