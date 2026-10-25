//! The app's own database (plan X1): a SQLite file in the app's data folder holding every table the
//! web side stores (songs, results, lessons, recordings …) as JSON documents. The web side's
//! DocLibraryStore / DocResultsStore (packages/storage/src/doc-store.ts) talk to it through these
//! commands; the same contract tests run against an in-memory twin.

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};

pub struct Store {
    conn: Mutex<Connection>,
}

const SCHEMA: &str = "
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS docs (tbl TEXT NOT NULL, k TEXT NOT NULL, idx TEXT, v TEXT NOT NULL, PRIMARY KEY (tbl, k));
CREATE INDEX IF NOT EXISTS docs_idx ON docs (tbl, idx);
";

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Store> {
        let conn = Connection::open(path)?;
        conn.execute_batch(SCHEMA)?;
        Ok(Store { conn: Mutex::new(conn) })
    }

    #[cfg(test)]
    pub fn in_memory() -> rusqlite::Result<Store> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        Ok(Store { conn: Mutex::new(conn) })
    }

    pub fn get(&self, tbl: &str, k: &str) -> rusqlite::Result<Option<String>> {
        self.conn.lock().unwrap().query_row("SELECT v FROM docs WHERE tbl = ?1 AND k = ?2", params![tbl, k], |r| r.get(0)).optional()
    }

    pub fn put(&self, tbl: &str, k: &str, v: &str, idx: Option<&str>) -> rusqlite::Result<()> {
        self.conn.lock().unwrap().execute(
            "INSERT INTO docs (tbl, k, idx, v) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (tbl, k) DO UPDATE SET idx = excluded.idx, v = excluded.v",
            params![tbl, k, idx, v],
        )?;
        Ok(())
    }

    pub fn delete(&self, tbl: &str, k: &str) -> rusqlite::Result<()> {
        self.conn.lock().unwrap().execute("DELETE FROM docs WHERE tbl = ?1 AND k = ?2", params![tbl, k])?;
        Ok(())
    }

    pub fn list(&self, tbl: &str, idx: Option<&str>) -> rusqlite::Result<Vec<String>> {
        let conn = self.conn.lock().unwrap();
        let mut out = Vec::new();
        match idx {
            Some(i) => {
                let mut q = conn.prepare("SELECT v FROM docs WHERE tbl = ?1 AND idx = ?2")?;
                for row in q.query_map(params![tbl, i], |r| r.get::<_, String>(0))? {
                    out.push(row?);
                }
            }
            None => {
                let mut q = conn.prepare("SELECT v FROM docs WHERE tbl = ?1")?;
                for row in q.query_map(params![tbl], |r| r.get::<_, String>(0))? {
                    out.push(row?);
                }
            }
        }
        Ok(out)
    }

    pub fn delete_where(&self, tbl: &str, idx: &str) -> rusqlite::Result<()> {
        self.conn.lock().unwrap().execute("DELETE FROM docs WHERE tbl = ?1 AND idx = ?2", params![tbl, idx])?;
        Ok(())
    }

    pub fn clear(&self, tbl: &str) -> rusqlite::Result<()> {
        self.conn.lock().unwrap().execute("DELETE FROM docs WHERE tbl = ?1", params![tbl])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn documents_by_key_and_index() {
        let s = Store::in_memory().unwrap();
        s.put("songs", "a", "{\"id\":\"a\"}", Some("h1")).unwrap();
        s.put("songs", "b", "{\"id\":\"b\"}", Some("h2")).unwrap();
        s.put("results", "r1", "{}", Some("a")).unwrap();
        assert_eq!(s.get("songs", "a").unwrap().as_deref(), Some("{\"id\":\"a\"}"));
        assert_eq!(s.get("songs", "zz").unwrap(), None);
        assert_eq!(s.list("songs", Some("h2")).unwrap(), vec!["{\"id\":\"b\"}"]);
        assert_eq!(s.list("songs", None).unwrap().len(), 2);
        s.put("songs", "a", "{\"id\":\"a\",\"v\":2}", Some("h1")).unwrap(); // replace
        assert_eq!(s.list("songs", None).unwrap().len(), 2);
        s.delete_where("results", "a").unwrap();
        assert!(s.list("results", None).unwrap().is_empty());
        s.delete("songs", "a").unwrap();
        s.clear("songs").unwrap();
        assert!(s.list("songs", None).unwrap().is_empty());
    }

    #[test]
    fn survives_reopening_the_file() {
        let path = std::env::temp_dir().join(format!("keysutra-store-test-{}.db", std::process::id()));
        {
            let s = Store::open(&path).unwrap();
            s.put("kv", "x", "{\"value\":1}", None).unwrap();
        }
        let s = Store::open(&path).unwrap();
        assert_eq!(s.get("kv", "x").unwrap().as_deref(), Some("{\"value\":1}"));
        drop(s);
        let _ = std::fs::remove_file(&path);
    }
}
