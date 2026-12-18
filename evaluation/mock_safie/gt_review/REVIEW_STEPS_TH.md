# ขั้นตอนตรวจ Ground Truth และวัดผล (gfrestaurant2.MP4)

## สิ่งที่เตรียมไว้แล้ว
- `GT_DRAFT_gfrestaurant2.csv` ป้ายร่าง 176 แถว (7 โต๊ะ, หลายช่วงเวลา) ทุกแถว `labeler = claude_visual_draft`, `verified = no`
- Claude ติดป้ายจากการดูภาพเฟรมจริงเท่านั้น ไม่ได้ดูผล YOLO ระหว่างติดป้าย
  (ยกเว้นโต๊ะ V2 ช่วง 3:20–6:20 ที่เคยเห็นผลระบบมาก่อน แถวเหล่านี้มีหมายเหตุ "check carefully" ให้ตรวจละเอียด)
- 10 แถวที่ Claude ไม่แน่ใจ มีกรอบสีส้มและคำว่า "ไม่แน่ใจ"
- `review.html` หน้าตรวจ: รูปโต๊ะพร้อมกรอบ Zone สีแดง + ป้ายที่เสนอ คลิกรูปเพื่อดูภาพเต็มเฟรม

## ขั้นตอนตรวจ (หน้าที่ของคุณมีแค่นี้)
1. เปิด `evaluation\mock_safie\gt_review\review.html` ด้วย Chrome หรือ Edge
2. ดูแต่ละการ์ด ตัดสินจาก **คนในกรอบสีแดง** (จุดเท้า/ที่นั่งอยู่ในกรอบ) แล้วกดปุ่มเดียว:
   - **ถูกต้อง** = ป้ายที่เสนอถูก
   - **แก้เป็น occupied** / **แก้เป็น available** = ป้ายผิด ให้แก้
   - **ไม่แน่ใจ: ตัดออก** = ดูไม่ออก เห็นไม่ชัด หรือเถียงได้ทั้งสองทาง **ห้ามเดา ให้ตัดออก**
3. เกณฑ์ที่ใช้ร่าง (ใช้เกณฑ์เดียวกันตอนตรวจ):
   - occupied = มีลูกค้านั่งใช้โต๊ะ หรือ ลูกค้าลุกไปชั่วคราวโดยของยังวางอยู่และกลับมาที่เดิม
   - available = ไม่มีลูกค้า, คนเดินผ่าน, พนักงานมาเก็บ/เสิร์ฟโต๊ะที่ว่าง, ลูกค้าออกจากร้านแล้ว
   - ถ้าไม่เห็นด้วยกับเกณฑ์ข้อใด ให้แก้ทุกแถวที่เกี่ยวข้องให้ตรงกัน หรือตัดออกทั้งกลุ่ม
4. ถ้า scenario ผิด เลือกใหม่ในช่อง scenario (ไม่บังคับ)
5. ใช้ตัวกรอง "ยังไม่ตรวจ" เพื่อหาแถวที่เหลือ ความคืบหน้าเก็บในเบราว์เซอร์อัตโนมัติ
6. ตรวจเสร็จ กด **ดาวน์โหลด GT_REVIEWED_gfrestaurant2.csv** แล้วย้ายไฟล์มาไว้ที่
   `C:\xampp\htdocs\safie_ai\evaluation\mock_safie\gt_review\`
   (ถ้าจะตรวจใน Excel แทน: เปิด `GT_DRAFT_gfrestaurant2.csv` กรอกคอลัมน์ `review` เป็น `ok` / `occupied` / `available` / `exclude`
   แล้ว Save As ชื่อ `GT_REVIEWED_gfrestaurant2.csv` แบบ CSV UTF-8 ห้ามแก้คอลัมน์อื่น)

แถวที่ไม่ได้กดอะไรเลย จะไม่ถูกนำไปคำนวณ (เท่ากับตัดออก)

## คำสั่งวัดผล (หลังตรวจเสร็จ)
```bat
cd C:\xampp\htdocs\safie_ai
.venv\Scripts\activate
python evaluation\mock_safie\run_verified_metrics.py --review evaluation\mock_safie\gt_review\GT_REVIEWED_gfrestaurant2.csv --check-only
python evaluation\mock_safie\run_verified_metrics.py --review evaluation\mock_safie\gt_review\GT_REVIEWED_gfrestaurant2.csv
```
- คำสั่งแรกตรวจไฟล์อย่างเดียว บอกจำนวนแถวที่ยืนยัน/แก้/ตัดออก ถ้ามีปัญหาจะบอกบรรทัดที่ผิดและไม่รันอะไร
- คำสั่งที่สองใช้ **เฉพาะแถวที่ตรวจแล้ว** สร้าง prediction ใหม่จากวิดีโอที่ conf 0.25 / 0.30 / 0.35 (Zone เดียวกัน, ทุก 10 วินาที)
  แล้ววัด Accuracy / Precision / Recall / F1 ด้วย Ground Truth ชุดเดียวกันทั้งสามค่า ใช้เวลาประมาณ 2–5 นาที
- ผลถูกเขียนลง `evaluation\PHASE1_RESULTS.md` (ส่วนบนสุด) และเก็บทุกไฟล์ไว้ใน `evaluation\phase1_runs\verified_gt_<วันเวลา>\`
  ไฟล์ PHASE1_RESULTS.md เดิมถูกสำรองไว้ในโฟลเดอร์นั้นก่อนแก้ทุกครั้ง รันซ้ำได้ ส่วนผลในไฟล์จะถูกแทนด้วยรอบล่าสุด
- ถ้าวิดีโออยู่ที่อื่น เพิ่ม `--video "path\to\gfrestaurant2.MP4"`

## ข้อควรรู้ก่อนนำผลไปรายงาน
- **Zone ยังเป็น DRAFT** ที่ Claude วาดเพื่อทดสอบ ถ้าจะวาด Zone ใหม่ใน Camera Setup ให้ทำ **ก่อน** ตรวจ
  เพราะ Zone ใหม่ทำให้กรอบในรูปตรวจและ prediction เปลี่ยน ต้องสร้างชุดตรวจใหม่ (บอก Claude ได้)
- ผลเป็นการทดลองแบบควบคุมด้วยวิดีโอเดียว ไม่ใช่กล้อง Safie จริง และตัวอย่างเลือกตามช่วง scenario ไม่ใช่สุ่มทั้งวัน
- `customer_going_to_restroom` ยังเป็น Pending suitable video evidence (ไม่เห็นคนไปห้องน้ำแล้วกลับมาในวิดีโอนี้)
