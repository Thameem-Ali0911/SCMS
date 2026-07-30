-- V3__fix_enum_columns.sql
--
-- PostgreSQL version: use CHECK constraints instead of MySQL ENUM type.
-- This enforces the same value restrictions at the database level.
ALTER TABLE complaints
DROP CONSTRAINT IF EXISTS chk_complaints_priority;

ALTER TABLE complaints
ADD CONSTRAINT chk_complaints_priority
CHECK (priority IN ('low', 'medium', 'high', 'critical'));

ALTER TABLE complaint_versions
ADD CONSTRAINT chk_complaint_versions_change_type
CHECK (change_type IN ('create', 'update', 'status_change', 'assign', 'resolve', 'close', 'soft_delete'));
-- V3__fix_complaints_priority_enum.sql
--
-- PostgreSQL version: use CHECK constraints instead of MySQL ENUM type.
-- This enforces the same value restrictions at the database level.

