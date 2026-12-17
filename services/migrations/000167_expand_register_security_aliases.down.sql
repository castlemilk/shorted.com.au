-- Remove only the aliases seeded by migration 000167, preserving 000097 seeds
-- and any human curation added afterwards.

DELETE FROM register_security_aliases WHERE curated_by = 'seed_000167';
