from django.db import migrations


def repair_opening_hours_timestamps(apps, schema_editor):
    connection = schema_editor.connection
    with connection.cursor() as cursor:
        existing_tables = connection.introspection.table_names(cursor)
        if 'opening_hours' not in existing_tables:
            return

        columns = {
            column.name
            for column in connection.introspection.get_table_description(cursor, 'opening_hours')
        }

        statements = []
        if 'created_at' not in columns:
            statements.append(
                "ALTER TABLE opening_hours ADD COLUMN created_at datetime(6) NULL DEFAULT CURRENT_TIMESTAMP(6)"
            )
        if 'updated_at' not in columns:
            statements.append(
                "ALTER TABLE opening_hours ADD COLUMN updated_at datetime(6) NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"
            )

        for statement in statements:
            cursor.execute(statement)


class Migration(migrations.Migration):

    dependencies = [
        ('booking', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(repair_opening_hours_timestamps, migrations.RunPython.noop),
    ]