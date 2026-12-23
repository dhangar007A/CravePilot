CREATE TYPE city_name AS ENUM ('Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune');
CREATE TYPE diet_type AS ENUM ('veg','jain','eggetarian','nonveg');
CREATE TYPE order_state AS ENUM ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED');
CREATE DOMAIN allergen_list AS text[] CHECK (
  VALUE <@ ARRAY['peanut','tree_nut','gluten','soy','dairy','shellfish','egg']::text[]
  AND array_position(VALUE,NULL) IS NULL
);

CREATE TABLE restaurants (
  id text PRIMARY KEY CHECK (id ~ '^R[0-9]{3}$'),
  name text NOT NULL, city city_name NOT NULL, cuisine text NOT NULL, description text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  rating double precision NOT NULL CHECK (rating BETWEEN 0 AND 5),
  is_open boolean NOT NULL, open_hours text NOT NULL, price_band int NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);
CREATE INDEX restaurants_city ON restaurants(city, is_open, cuisine);
CREATE TABLE dishes (
  id text PRIMARY KEY CHECK (id ~ '^D[0-9]{4}$'),
  restaurant_id text NOT NULL REFERENCES restaurants,
  name text NOT NULL, veg_type text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
  jain_friendly boolean NOT NULL CHECK (NOT jain_friendly OR veg_type='veg'),
  spice_level int NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens allergen_list NOT NULL, price int NOT NULL CHECK (price>0),
  prep_minutes int NOT NULL CHECK (prep_minutes>0),
  rating double precision NOT NULL CHECK (rating BETWEEN 0 AND 5),
  UNIQUE(restaurant_id,id)
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE, password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((email IS NULL) = (password_hash IS NULL))
);
CREATE TABLE profiles (
  owner_id uuid PRIMARY KEY REFERENCES users, diet diet_type NOT NULL, allergens allergen_list NOT NULL,
  budget int NOT NULL CHECK (budget>0), city city_name NOT NULL, address text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  revision int NOT NULL DEFAULT 0 CHECK (revision>=0)
);
CREATE TABLE credentials (
  digest text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users,
  expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX credentials_owner ON credentials(owner_id);
CREATE TABLE carts (
  owner_id uuid PRIMARY KEY REFERENCES users, id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  revision int NOT NULL DEFAULT 0 CHECK (revision>=0),
  constraints jsonb NOT NULL DEFAULT '{}',
  restaurant_id text REFERENCES restaurants,
  UNIQUE(owner_id,restaurant_id)
);
CREATE TABLE cart_items (
  owner_id uuid NOT NULL, restaurant_id text NOT NULL, dish_id text NOT NULL,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  PRIMARY KEY(owner_id,dish_id),
  FOREIGN KEY(owner_id,restaurant_id) REFERENCES carts(owner_id,restaurant_id),
  FOREIGN KEY(restaurant_id,dish_id) REFERENCES dishes(restaurant_id,id)
);
CREATE TABLE previews (
  ref uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES carts,
  quote jsonb NOT NULL, expires_at timestamptz NOT NULL,
  UNIQUE(owner_id, ref)
);
CREATE TABLE challenges (
  digest text PRIMARY KEY, owner_id uuid NOT NULL, preview_ref uuid NOT NULL,
  stage text NOT NULL CHECK (stage IN ('initial','extra')),
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','revoked','consumed')),
  UNIQUE(preview_ref,stage),
  FOREIGN KEY(owner_id,preview_ref) REFERENCES previews(owner_id,ref)
);
CREATE UNIQUE INDEX one_active_approval ON challenges(owner_id) WHERE state='active';
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL, preview_ref uuid UNIQUE NOT NULL,
  restaurant_id text NOT NULL REFERENCES restaurants, address text NOT NULL, total int NOT NULL CHECK (total>0),
  eta_minutes int NOT NULL CHECK (eta_minutes>0),
  status order_state NOT NULL DEFAULT 'PLACED', placed_at timestamptz NOT NULL, next_transition timestamptz,
  FOREIGN KEY(owner_id,preview_ref) REFERENCES previews(owner_id,ref)
);
CREATE INDEX orders_due ON orders(next_transition) WHERE next_transition IS NOT NULL;
CREATE INDEX orders_owner ON orders(owner_id, placed_at DESC);
CREATE TABLE order_items (
  order_id uuid NOT NULL REFERENCES orders, dish_id text NOT NULL REFERENCES dishes,
  name text NOT NULL, unit_price int NOT NULL CHECK (unit_price>0),
  quantity int NOT NULL CHECK (quantity>0), PRIMARY KEY(order_id,dish_id)
);
CREATE TABLE order_events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders, status order_state NOT NULL,
  at timestamptz NOT NULL, UNIQUE(order_id,status)
);
