
-- =========================
-- ENUMS
-- =========================
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TYPE public.case_status AS ENUM ('pending', 'verified', 'suspicious', 'fraud');
CREATE TYPE public.case_category AS ENUM ('image', 'document', 'screenshot', 'text', 'url');
CREATE TYPE public.vote_type AS ENUM ('helpful', 'not_helpful');

-- =========================
-- PROFILES
-- =========================
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  avatar_url TEXT,
  bio TEXT,
  trust_points INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Profiles are viewable by everyone"
  ON public.profiles FOR SELECT USING (true);

CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- =========================
-- USER ROLES (separate table — security best practice)
-- =========================
CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

CREATE POLICY "Users can view own roles"
  ON public.user_roles FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Admins can view all roles"
  ON public.user_roles FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can manage roles"
  ON public.user_roles FOR ALL USING (public.has_role(auth.uid(), 'admin'));

-- =========================
-- EVIDENCE CASES
-- =========================
CREATE TABLE public.evidence_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  category public.case_category NOT NULL,
  evidence_url TEXT,
  evidence_text TEXT,
  status public.case_status NOT NULL DEFAULT 'pending',
  trust_score INTEGER,
  ai_verdict TEXT,
  ai_reasoning TEXT,
  ai_findings JSONB DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT false,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.evidence_cases ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_cases_user ON public.evidence_cases(user_id);
CREATE INDEX idx_cases_status ON public.evidence_cases(status);
CREATE INDEX idx_cases_public ON public.evidence_cases(is_public) WHERE is_public = true;

CREATE POLICY "Users view own cases"
  ON public.evidence_cases FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Anyone views public cases"
  ON public.evidence_cases FOR SELECT
  USING (is_public = true);

CREATE POLICY "Admins view all cases"
  ON public.evidence_cases FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Authenticated users create cases"
  ON public.evidence_cases FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own cases"
  ON public.evidence_cases FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Admins update any case"
  ON public.evidence_cases FOR UPDATE
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Users delete own cases"
  ON public.evidence_cases FOR DELETE
  USING (auth.uid() = user_id);

CREATE POLICY "Admins delete any case"
  ON public.evidence_cases FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));

-- =========================
-- CASE VOTES
-- =========================
CREATE TABLE public.case_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.evidence_cases(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vote public.vote_type NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, user_id)
);
ALTER TABLE public.case_votes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone views votes"
  ON public.case_votes FOR SELECT USING (true);

CREATE POLICY "Authenticated users vote"
  ON public.case_votes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users update own vote"
  ON public.case_votes FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users delete own vote"
  ON public.case_votes FOR DELETE USING (auth.uid() = user_id);

-- =========================
-- CASE COMMENTS
-- =========================
CREATE TABLE public.case_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES public.evidence_cases(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.case_comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone views comments on public cases"
  ON public.case_comments FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.evidence_cases c WHERE c.id = case_id AND c.is_public = true));

CREATE POLICY "Authenticated users comment"
  ON public.case_comments FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users delete own comments"
  ON public.case_comments FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "Admins delete any comment"
  ON public.case_comments FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

-- =========================
-- TRIGGERS
-- =========================
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_cases_updated BEFORE UPDATE ON public.evidence_cases
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Auto-create profile + default 'user' role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email,'@',1)));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user');
  RETURN NEW;
END $$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Award trust points when user's case gets verified
CREATE OR REPLACE FUNCTION public.award_trust_points()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('verified','fraud') AND (OLD.status IS NULL OR OLD.status = 'pending') THEN
    UPDATE public.profiles SET trust_points = trust_points + 10 WHERE id = NEW.user_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_award_points AFTER UPDATE ON public.evidence_cases
  FOR EACH ROW EXECUTE FUNCTION public.award_trust_points();

-- =========================
-- STORAGE BUCKET
-- =========================
INSERT INTO storage.buckets (id, name, public)
VALUES ('evidence', 'evidence', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated users upload evidence"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'evidence' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "Anyone reads evidence"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'evidence');

CREATE POLICY "Users delete own evidence"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'evidence' AND auth.uid()::text = (storage.foldername(name))[1]);
