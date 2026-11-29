-- RETIRED 29 Nov 2026 (Phase A). The original body granted admin by writing
-- a shared admin email into auth.users metadata and by hardcoding that
-- email into is_admin(). That credential path is removed: the hardcoded
-- check is gone from AuthModal, and 2026-11-29_admin_role_gate.sql
-- redefines is_admin() to read profiles.role only. Admin promotion is a
-- manual step (database/promote-admin-manual.sql). Kept as a stub so
-- migration history stays ordered; do not restore the original body.
SELECT 1;
