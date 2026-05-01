import psycopg2

conn = psycopg2.connect(
    host='aws-1-ap-south-1.pooler.supabase.com',
    port=5432, database='postgres',
    user='postgres.qnndqowtocscumrijjts',
    password='Sansy_7626**', sslmode='require'
)
cur = conn.cursor()

tables = ['materials', 'question_bank', 'session_enrollments', 'attendance', 'notifications', 'certificates', 'flashcards', 'campus_geofence']

for table in tables:
    cur.execute(f"SELECT column_name FROM information_schema.columns WHERE table_name = '{table}'")
    cols = [r[0] for r in cur.fetchall()]
    print(f'{table}: {cols}')

conn.close()
