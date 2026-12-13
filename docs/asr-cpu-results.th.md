# ผลทดสอบ Velo ASR บน CPU สำหรับทีม Support

## วิธีวัดซ้ำ

ใช้ Node 22 ขึ้นไปและเครื่องที่ build Velo ได้ เครื่องมือสำหรับงานไฟล์นี้สร้างสำเนา WAV และผลถอดเสียงชั่วคราวในโฟลเดอร์แยกแล้วลบเมื่อจบแต่ละคลิป ใช้กับไฟล์ทดสอบที่ได้รับอนุญาตเท่านั้น ห้ามต่อเข้ากับบอทประชุมสด

1. ตรวจตัวให้คะแนนด้วย `node --test scripts/asr/score.test.mjs` จาก root
2. สร้างชุดสังเคราะห์บน Mac ที่มีเสียง th-TH, Swift, Python, NumPy และ SciPy ด้วย `python3 scripts/asr/synthesize.py /tmp/velo-synthetic` เลือกปลายทางใหม่ คัดลอก WAV สองไฟล์เดียวกันไปเครื่องทดสอบอื่นเพื่อให้เทียบกันได้
3. ใช้โมเดล multilingual ในเครื่อง ส่วน Whisper ใช้ไฟล์ ggml โดยตรงไม่ผ่านตัวดาวน์โหลดของแอป

```sh
cargo build --manifest-path src-tauri/Cargo.toml --release --example transcription_bench
node scripts/asr/bench.mjs scripts/asr/synthetic.json /tmp/velo-synthetic whisper src-tauri/target/release/examples/transcription_bench /path/to/ggml-base-q5_1.bin
node scripts/asr/bench.mjs scripts/asr/synthetic.json /tmp/velo-synthetic typhoon /path/to/typhoon-asr /path/to/edge
```

บน Windows ให้ใช้ transcription_bench.exe และเปลี่ยน path ตามเครื่อง ตัวตรวจ Typhoon รองรับเฉพาะผลที่ยืนยัน Accelerate บน Mac หากพบ backend อื่นจะหยุดเพื่อให้ตรวจสอบก่อน

สำหรับการวัดเฉพาะ Rust engine ให้ตั้ง VELO_TEST_MEDIA เป็น WAV mono 16 kHz PCM16 และ VELO_WHISPER_MODEL เป็นไฟล์โมเดล แล้วรันจาก src-tauri

```sh
cargo test --test asr_cpu
cargo test --release --test asr_cpu cpu_fixture -- --ignored --nocapture
```

คำสั่งหลังรวมเวลาโหลดโมเดลและถอดเสียงในโปรเซสเดียว ไม่มีเวลาแยกเสียงหรือการสื่อสารกับ worker รายงานจำนวนช่วงโดยไม่แสดงข้อความ ถ้าไม่มีไฟล์หรือยืนยัน CPU ไม่ได้จะล้มเหลว

## ชุดเสียงและวิธีให้คะแนน

- [ชุดสังเคราะห์](../scripts/asr/synthetic.json) มี 9 ประโยคไทยและ 3 ประโยคไทยปนอังกฤษ อ่านทีละประโยคด้วยเสียงเดียวที่อัตรา 0.43 แล้วต่อเป็น 2 ไฟล์ตามกลุ่ม
- CER รวมจำนวนแก้ไขระดับ Unicode code point หารด้วยจำนวนอักขระอ้างอิงทั้งหมดหลังปรับ NFC ตัวพิมพ์ ช่องว่างและวรรคตอน แปลงเฉพาะคำเลขเต็ม เก้า สิบห้า ยี่สิบสาม เป็น 9, 15, 23
- termRecall นับคำสำคัญที่พบตามจำนวนครั้งในแต่ละคลิป ยอมรับ เอพีไอ, ซัพพอร์ต และ ซัพพอร์ท ในคะแนนศัพท์เท่านั้น falseTerms นับคำในรายการที่เกินจากต้นฉบับ รวม IGENCO ที่ใส่เป็นคำลวง ค่า null หมายถึงไม่มีตัวหาร
- คะแนนศัพท์ระดับคลิปอาจนับคำที่ย้ายไปผิดประโยคได้ ตรวจเลขและคำปฏิเสธกับต้นฉบับทีละประโยคก่อนใช้งานจริง
- ชุดเสียงคนจริงให้สร้าง manifest นอก repo ตามตัวอย่าง แยกหนึ่งประโยคต่อแถว ใช้ id ไม่ซ้ำ group เป็น thai, mixed หรือ silence ใส่ reference ว่างสำหรับเสียงเงียบและกำหนด terms รวมคำลวง ใส่ sourceMs ตามความยาวเสียงจริง แยกผู้พูดชุดปรับค่าออกจากชุดสอบ ห้ามนำไฟล์ลูกค้าหรือบทถอดเสียงเข้า Git
