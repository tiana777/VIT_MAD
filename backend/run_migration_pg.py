import psycopg2
from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT

conn = psycopg2.connect(
    host="localhost",
    port=5432,
    user="postgres",
    password="postgres",
    database="tms_express_db"
)
conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)
cur = conn.cursor()

with open('migration_v5.1.0.sql', 'r') as f:
    sql = f.read()

for stmt in sql.split(';'):
    stmt = stmt.strip()
    if stmt:
        try:
            cur.execute(stmt)
            print(f"OK: {stmt[:60]}...")
        except Exception as e:
            print(f"Error: {e}\nStmt: {stmt[:100]}")

print('Migration executed')

# Verify
cur.execute("""
    SELECT column_name FROM information_schema.columns 
    WHERE table_name = 'colis' AND column_name IN ('date_reception', 'frais_retour')
""")
print('colis new columns:', [row[0] for row in cur.fetchall()])

cur.execute("SELECT tablename FROM pg_tables WHERE tablename IN ('parametres_systeme', 'audit_log')")
print('New tables:', [row[0] for row in cur.fetchall()])

cur.execute("SELECT code, valeur FROM parametres_systeme")
print('Params:', cur.fetchall())

cur.close()
conn.close()