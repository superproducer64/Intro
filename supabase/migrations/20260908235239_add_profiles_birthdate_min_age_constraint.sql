ALTER TABLE profiles
ADD CONSTRAINT profiles_birthdate_min_age
CHECK (birthdate IS NULL OR birthdate <= (now() - interval '18 years'));
