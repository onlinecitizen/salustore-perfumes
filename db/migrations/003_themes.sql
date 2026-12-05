-- Appearance: per-user theme (NULL = follow the store default) and the store default theme.
ALTER TABLE users ADD COLUMN theme JSONB;
ALTER TABLE stores ADD COLUMN theme JSONB NOT NULL DEFAULT '{"preset":"plum","textSize":"normal"}';
