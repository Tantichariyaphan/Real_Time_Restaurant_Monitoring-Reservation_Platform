from django.db import migrations


def repair_notifications_schema(apps, schema_editor):
    connection = schema_editor.connection
    with connection.cursor() as cursor:
        existing_tables = connection.introspection.table_names(cursor)
        if 'notifications' not in existing_tables:
            return

        columns = {
            column.name
            for column in connection.introspection.get_table_description(cursor, 'notifications')
        }

        statements = []
        if 'notification_type' not in columns:
            statements.append(
                "ALTER TABLE notifications ADD COLUMN notification_type varchar(50) NULL"
            )
        if 'title' not in columns:
            statements.append(
                "ALTER TABLE notifications ADD COLUMN title varchar(255) NULL"
            )
        if 'restaurant_id' not in columns:
            statements.append(
                "ALTER TABLE notifications ADD COLUMN restaurant_id bigint NULL"
            )
        if 'booking_id' not in columns:
            statements.append(
                "ALTER TABLE notifications ADD COLUMN booking_id bigint NULL"
            )
        if 'read_at' not in columns:
            statements.append(
                "ALTER TABLE notifications ADD COLUMN read_at datetime(6) NULL"
            )

        for statement in statements:
            cursor.execute(statement)

        if 'notification_type' not in columns:
            cursor.execute(
                "UPDATE notifications SET notification_type = 'booking_created' WHERE notification_type IS NULL OR notification_type = ''"
            )
            cursor.execute(
                "ALTER TABLE notifications MODIFY COLUMN notification_type varchar(50) NOT NULL"
            )

        if 'title' not in columns:
            cursor.execute(
                "UPDATE notifications SET title = 'Notification' WHERE title IS NULL OR title = ''"
            )
            cursor.execute(
                "ALTER TABLE notifications MODIFY COLUMN title varchar(255) NOT NULL"
            )


class Migration(migrations.Migration):

    dependencies = [
        ('booking', '0002_repair_opening_hours_timestamps'),
    ]

    operations = [
        migrations.RunPython(repair_notifications_schema, migrations.RunPython.noop),
    ]