-- ==============================================================================
-- RBAC & STAFF PROFILES MIGRATION FOR MIE AYAM SURABAYA
-- Jalankan script ini di Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. Tabel profil & peran staf dashboard (Owner & Admin)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('owner', 'admin')),
  is_active boolean NOT NULL DEFAULT true,
  avatar_path text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_role_active
  ON public.user_profiles (role, is_active);

-- 2. Fungsi helper role (SECURITY DEFINER agar tidak kena rekursi RLS)
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.user_profiles
  WHERE id = auth.uid()
    AND is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_app_role() IN ('owner', 'admin'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_active_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_app_role() = 'owner', false);
$$;

-- 3. RLS pada public.user_profiles
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can view own profile or owner can view all" ON public.user_profiles;
CREATE POLICY "Staff can view own profile or owner can view all"
ON public.user_profiles
FOR SELECT
TO authenticated
USING (id = auth.uid() OR public.is_active_owner());

DROP POLICY IF EXISTS "Owner can insert staff profiles" ON public.user_profiles;
CREATE POLICY "Owner can insert staff profiles"
ON public.user_profiles
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_owner());

DROP POLICY IF EXISTS "Owner or self can update profile safely" ON public.user_profiles;
CREATE POLICY "Owner or self can update profile safely"
ON public.user_profiles
FOR UPDATE
TO authenticated
USING (public.is_active_owner() OR (id = auth.uid() AND public.is_active_staff()))
WITH CHECK (
  public.is_active_owner()
  OR (
    id = auth.uid()
    AND role = public.current_app_role()
    AND is_active = true
  )
);

DROP POLICY IF EXISTS "Owner can delete staff profiles" ON public.user_profiles;
CREATE POLICY "Owner can delete staff profiles"
ON public.user_profiles
FOR DELETE
TO authenticated
USING (public.is_active_owner());

-- 4. Backfill akun Owner / Admin yang sudah ada di auth.users
INSERT INTO public.user_profiles (id, email, full_name, role, is_active, avatar_path)
SELECT
  u.id,
  COALESCE(u.email, ''),
  COALESCE(
    NULLIF(TRIM(u.raw_user_meta_data->>'name'), ''),
    NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
    SPLIT_PART(COALESCE(u.email, 'Pengelola'), '@', 1)
  ),
  CASE
    WHEN LOWER(COALESCE(u.raw_app_meta_data->>'role', u.raw_user_meta_data->>'role', '')) = 'owner'
      OR LOWER(COALESCE(u.email, '')) LIKE '%owner%' THEN 'owner'
    ELSE 'admin'
  END,
  true,
  NULLIF(TRIM(u.raw_user_meta_data->>'avatar_path'), '')
FROM auth.users u
WHERE
  LOWER(COALESCE(u.raw_app_meta_data->>'role', u.raw_user_meta_data->>'role', '')) IN ('owner', 'admin')
  OR LOWER(COALESCE(u.email, '')) LIKE '%owner%'
  OR LOWER(COALESCE(u.email, '')) LIKE '%admin%'
ON CONFLICT (id) DO NOTHING;

-- 5. Perketat RLS menu_items (Publik baca, hanya Owner aktif yang bisa ubah)
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all access to menu_items" ON public.menu_items;
DROP POLICY IF EXISTS "Public can read menu_items" ON public.menu_items;
DROP POLICY IF EXISTS "Owner can insert menu_items" ON public.menu_items;
DROP POLICY IF EXISTS "Owner can update menu_items" ON public.menu_items;
DROP POLICY IF EXISTS "Owner can delete menu_items" ON public.menu_items;

CREATE POLICY "Public can read menu_items"
ON public.menu_items
FOR SELECT
TO public
USING (true);

CREATE POLICY "Owner can insert menu_items"
ON public.menu_items
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_owner());

CREATE POLICY "Owner can update menu_items"
ON public.menu_items
FOR UPDATE
TO authenticated
USING (public.is_active_owner())
WITH CHECK (public.is_active_owner());

CREATE POLICY "Owner can delete menu_items"
ON public.menu_items
FOR DELETE
TO authenticated
USING (public.is_active_owner());

-- 6. Perketat RLS orders (Owner & Admin aktif dapat kelola termasuk hapus)
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all access to orders" ON public.orders;
DROP POLICY IF EXISTS "Staff can manage orders" ON public.orders;

CREATE POLICY "Staff can manage orders"
ON public.orders
FOR ALL
TO authenticated
USING (public.is_active_staff())
WITH CHECK (public.is_active_staff());

-- 7. Perketat RLS store_status (Publik baca, Owner & Admin aktif dapat buka/tutup)
ALTER TABLE public.store_status ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all access to store_status" ON public.store_status;
DROP POLICY IF EXISTS "Public can read store_status" ON public.store_status;
DROP POLICY IF EXISTS "Staff can insert store_status" ON public.store_status;
DROP POLICY IF EXISTS "Staff can update store_status" ON public.store_status;

CREATE POLICY "Public can read store_status"
ON public.store_status
FOR SELECT
TO public
USING (true);

CREATE POLICY "Staff can insert store_status"
ON public.store_status
FOR INSERT
TO authenticated
WITH CHECK (public.is_active_staff());

CREATE POLICY "Staff can update store_status"
ON public.store_status
FOR UPDATE
TO authenticated
USING (public.is_active_staff())
WITH CHECK (public.is_active_staff());
