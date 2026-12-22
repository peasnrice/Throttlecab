-- Daily totals only. There is nothing here about an individual visitor.
CREATE TABLE counts (
  day    TEXT    NOT NULL,             -- YYYY-MM-DD, UTC
  name   TEXT    NOT NULL,             -- what happened: view, sound, connect...
  detail TEXT    NOT NULL DEFAULT '',  -- which one: a browser, a sound, a country...
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name, detail)
) WITHOUT ROWID;
