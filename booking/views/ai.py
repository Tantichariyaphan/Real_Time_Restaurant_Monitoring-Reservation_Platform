from booking.models import Table
from booking.services.detect import detect_people

def is_overlap(p, t):
    px1, py1, px2, py2 = p
    tx1 = t.x
    ty1 = t.y
    tx2 = t.x + t.width
    ty2 = t.y + t.height

    return not (px2 < tx1 or px1 > tx2 or py2 < ty1 or py1 > ty2)


def analyze_tables(image_path):
    people = detect_people(image_path)
    tables = Table.objects.all()

    for table in tables:
        occupied = False

        for p in people:
            if is_overlap(p, table):
                occupied = True
                break

        table.is_occupied = occupied
        table.save()