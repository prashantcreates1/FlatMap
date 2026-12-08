CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS media (
  id uuid PRIMARY KEY,
  mime text NOT NULL
);

CREATE TABLE IF NOT EXISTS sections (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  image_id uuid REFERENCES media(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, id)
);

CREATE TABLE IF NOT EXISTS hotspots (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL,
  section_id uuid NOT NULL,
  label text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Tower', 'Floor', 'Unit', 'Other')),
  points jsonb NOT NULL,
  target_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, section_id) REFERENCES sections(project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, target_id) REFERENCES sections(project_id, id)
);


ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS polygons jsonb NOT NULL DEFAULT '[]';
ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS color text;
ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Unspecified';
ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS tower_id uuid;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS angle_of uuid REFERENCES sections(id);

ALTER TABLE sections ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'Custom';
ALTER TABLE sections ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES sections(id);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS scene_number integer;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS inventory_status text NOT NULL DEFAULT 'Unspecified';

UPDATE sections AS scene SET kind = 'Overview'
WHERE scene.id IN (
  SELECT DISTINCT ON (project_id) id FROM sections
  ORDER BY project_id, (name = 'Site overview') DESC, created_at, id
) AND scene.kind = 'Custom'
  AND NOT EXISTS (SELECT 1 FROM sections AS root WHERE root.project_id = scene.project_id AND root.kind = 'Overview');

ALTER TABLE sections ADD COLUMN IF NOT EXISTS tower_details jsonb NOT NULL DEFAULT '{}';
ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS polygon_colors jsonb NOT NULL DEFAULT '[]';

ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS polygon_names jsonb NOT NULL DEFAULT '[]';

ALTER TABLE sections ADD COLUMN IF NOT EXISTS apartment_type text NOT NULL DEFAULT '';

ALTER TABLE sections ADD COLUMN IF NOT EXISTS apartment_size_sqft double precision CHECK (apartment_size_sqft > 0 AND apartment_size_sqft <= 1000000);

ALTER TABLE sections ADD COLUMN IF NOT EXISTS apartment_price jsonb;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS tour_url text;
CREATE TABLE IF NOT EXISTS apartment_requests (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  channel_partner text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, apartment_id) REFERENCES sections(project_id, id) ON DELETE CASCADE,
  UNIQUE (project_id, apartment_id, email)
);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS tour_url text;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS logo_id uuid REFERENCES media(id);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS visitor_intro jsonb NOT NULL DEFAULT '{"cityId":null,"areaId":null,"start":"site"}'::jsonb;
ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS map_details jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS map_library jsonb NOT NULL DEFAULT '{}';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS appearance jsonb NOT NULL DEFAULT '{"style":"glass","accent":"#bce9da","panel":"#10212b","roadArrow":"chevron","landmark":"building"}'::jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS visitor_gallery jsonb NOT NULL DEFAULT '{"hiddenConnectivity":[],"hiddenGallery":[],"entries":[]}'::jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS block_form jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS block_form jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS unit_plan_id uuid REFERENCES media(id);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS north_angle smallint CHECK (north_angle >= 0 AND north_angle < 360);
ALTER TABLE apartment_requests ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '';

ALTER TABLE projects ADD COLUMN IF NOT EXISTS inventory_palette jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE hotspots ADD COLUMN IF NOT EXISTS outline_style jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE sections ADD COLUMN IF NOT EXISTS floor_plan_size smallint CHECK (floor_plan_size BETWEEN 50 AND 100);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS video_id uuid REFERENCES media(id);
ALTER TABLE sections ADD COLUMN IF NOT EXISTS video_end text NOT NULL DEFAULT 'loop' CHECK (video_end IN ('loop', 'stop', 'next'));

ALTER TABLE media ADD COLUMN IF NOT EXISTS filename text;
CREATE TABLE IF NOT EXISTS studio_users (
  id uuid PRIMARY KEY,
  username text UNIQUE NOT NULL,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','editor','sales')),
  referral_code uuid UNIQUE NOT NULL,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS studio_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, user_id)
);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS published boolean NOT NULL DEFAULT false;
ALTER TABLE apartment_requests ADD COLUMN IF NOT EXISTS sales_code uuid;
ALTER TABLE apartment_requests ADD COLUMN IF NOT EXISTS sales_name text;
ALTER TABLE apartment_requests ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'enquiry'
  CHECK (review_status IN ('enquiry', 'pending', 'approved', 'rejected'));
ALTER TABLE apartment_requests ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE apartment_requests ADD COLUMN IF NOT EXISTS reviewed_by text;
CREATE UNIQUE INDEX IF NOT EXISTS apartment_enquiry_email_idx
  ON apartment_requests (project_id, apartment_id, email) WHERE review_status = 'enquiry';
CREATE UNIQUE INDEX IF NOT EXISTS apartment_pending_block_email_idx
  ON apartment_requests (project_id, apartment_id, email) WHERE review_status = 'pending';
CREATE INDEX IF NOT EXISTS hotspots_scene_order_idx ON hotspots (project_id, section_id, created_at, id);
CREATE INDEX IF NOT EXISTS apartment_requests_project_order_idx ON apartment_requests (project_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS studio_sessions_expiry_idx ON studio_sessions (expires_at);
DROP INDEX IF EXISTS apartment_open_block_email_idx;
ALTER TABLE apartment_requests DROP CONSTRAINT IF EXISTS apartment_requests_project_id_apartment_id_email_key;

ALTER TABLE projects ALTER COLUMN appearance SET DEFAULT '{"style":"glass","accent":"#a9baff","panel":"#141f37","roadArrow":"chevron","landmark":"building"}'::jsonb;
