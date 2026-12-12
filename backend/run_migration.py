import sqlite3

conn = sqlite3.connect('tms.db')
with open('migration_v5.1.0.sql', 'r') as f:
    sql = f.read()

for stmt in sql.split(';'):
    stmt = stmt.strip()
    if stmt:
        try:
            conn.execute(stmt)
        except Exception as e:
            print(f'Error: {e}\nStmt: {stmt[:100]}')

conn.commit()
print('Migration executed')

# Verify
cur = conn.execute('PRAGMA table_info(colis)')
print('colis columns:', [row[1] for row in cur.fetchall()])

cur = conn.execute('SELECT name FROM sqlite_master WHERE type="table" AND name IN ("parametres_systeme", "audit_log")')
print('New tables:', [row[0] for row in cur.fetchall()])

cur = conn.execute('SELECT code, valeur FROM parametres_systeme')
print('Params:', cur.fetchall())

conn.close()