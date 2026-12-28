import type { ChoiceKey, QuestionDifficulty, QuestionTeacher } from './types.js';

type DomainTag =
  | 'sql'
  | 'data_quality'
  | 'unstructured'
  | 'security'
  | 'electrical'
  | 'networking'
  | 'programming';

interface BankQuestion {
  domain: DomainTag;
  difficulty: QuestionDifficulty;
  question_text: string;
  choice_a: string;
  choice_b: string;
  choice_c: string;
  choice_d: string;
  correct_choice: ChoiceKey;
  explanation: string;
}

const DOMAIN_KEYWORDS: Record<DomainTag, string[]> = {
  sql: [
    'sql',
    'ฐานข้อมูล',
    'database',
    'select',
    'query',
    'table',
    'ตาราง',
    'relational',
    'เชิงโครงสร้าง',
    'rdbms',
    'mysql',
    'postgres',
    'ข้อมูลขนาดใหญ่',
    'big data',
  ],
  data_quality: [
    'คุณภาพข้อมูล',
    'data quality',
    'ความทันสมัย',
    'ความสมบูรณ์',
    'เป็นปัจจุบัน',
    'ตรวจสอบข้อมูล',
    'ข้อมูลซ้ำ',
    'cleansing',
    'ข้อมูลขนาดใหญ่',
    'big data',
  ],
  unstructured: [
    'ไม่มีโครงสร้าง',
    'unstructured',
    'semi-structured',
    'nosql',
    'json',
    'log',
    'big data',
    'ข้อมูลขนาดใหญ่',
    'data lake',
  ],
  security: [
    'ความปลอดภัย',
    'ความเสี่ยง',
    'security',
    'pdpa',
    'encryption',
    'เข้ารหัส',
    'สิทธิ์',
    'access control',
    'backup',
    'สำรองข้อมูล',
  ],
  electrical: [
    'ไฟฟ้า',
    'วงจร',
    'โอห์ม',
    'แรงดัน',
    'กระแส',
    'ความต้านทาน',
    'อิเล็กทรอนิกส์',
    'เบรกเกอร์',
    'มอเตอร์',
    'plc',
  ],
  networking: ['เครือข่าย', 'network', 'ip', 'subnet', 'router', 'switch', 'vlan', 'dns', 'dhcp', 'tcp'],
  programming: ['โปรแกรม', 'โค้ด', 'python', 'javascript', 'html', 'css', 'api', 'อัลกอริทึม', 'ซอฟต์แวร์'],
};

const CURATED_BANK: BankQuestion[] = [
  // === SQL & Database ===
  {
    domain: 'sql',
    difficulty: 'easy',
    question_text: 'คำสั่ง SQL ใดใช้สำหรับดึงข้อมูลคอลัมน์ student_name จากตาราง students เฉพาะผู้ที่อยู่ห้อง "ปวส.1/1"?',
    choice_a: "SELECT student_name FROM students WHERE room = 'ปวส.1/1';",
    choice_b: "GET student_name IN students FILTER room = 'ปวส.1/1';",
    choice_c: "FETCH student_name FROM students GROUP BY 'ปวส.1/1';",
    choice_d: "INSERT student_name INTO students WHERE room = 'ปวส.1/1';",
    correct_choice: 'A',
    explanation: 'คำสั่ง SELECT ... FROM ... WHERE ... เป็นโครงสร้างมาตรฐาน SQL สำหรับเลือกคอลัมน์และกรองเงื่อนไขแถว',
  },
  {
    domain: 'sql',
    difficulty: 'easy',
    question_text: 'ในฐานข้อมูลเชิงสัมพันธ์ (Relational Database) ข้อใดคือหน้าที่หลักของ Primary Key?',
    choice_a: 'ใช้ระบุตัวตนของแต่ละแถวในตารางไม่ให้ซ้ำซ้อนและห้ามเป็นค่าว่าง',
    choice_b: 'ใช้เรียงลำดับตัวอักษรของชื่อคอลัมน์ทั้งหมดในตารางอัตโนมัติ',
    choice_c: 'ใช้สำรองไฟล์ฐานข้อมูลไปยังเครื่องแม่ข่ายสำรองทุกชั่วโมง',
    choice_d: 'ใช้เข้ารหัสข้อมูลข้อความทั้งหมดให้กลายเป็นรหัสฐานสิบหก',
    correct_choice: 'A',
    explanation: 'Primary Key บังคับให้ค่าในคอลัมน์นั้นไม่ซ้ำกัน (Unique) และไม่เป็น NULL เพื่อใช้อ้างอิงแถวได้แม่นยำ',
  },
  {
    domain: 'sql',
    difficulty: 'medium',
    question_text: 'หากต้องการนับจำนวนรายการสั่งซื้อแยกตามรหัสลูกค้า และแสดงเฉพาะลูกค้าที่สั่งซื้อมากกว่า 5 ครั้ง ต้องใช้คู่คำสั่ง SQL ใด?',
    choice_a: 'GROUP BY customer_id HAVING COUNT(*) > 5',
    choice_b: 'WHERE COUNT(*) > 5 ORDER BY customer_id',
    choice_c: 'ORDER BY customer_id HAVING SUM(*) > 5',
    choice_d: 'GROUP BY customer_id WHERE COUNT(*) > 5',
    correct_choice: 'A',
    explanation: 'การกรองผลลัพธ์หลังการจัดกลุ่มด้วย Aggregate Function (เช่น COUNT) ต้องใช้ HAVING ไม่ใช่ WHERE',
  },
  {
    domain: 'sql',
    difficulty: 'medium',
    question_text: 'คำสั่ง INNER JOIN และ LEFT JOIN ใน SQL แตกต่างกันอย่างไร?',
    choice_a: 'INNER JOIN คืนเฉพาะแถวที่จับคู่กันได้ทั้งสองตาราง ส่วน LEFT JOIN เก็บแถวตารางซ้ายไว้ทั้งหมด',
    choice_b: 'INNER JOIN ใช้รวมตารางได้ไม่เกินสองตาราง ส่วน LEFT JOIN รวมได้เฉพาะคอลัมน์ตัวเลข',
    choice_c: 'INNER JOIN เรียงข้อมูลจากน้อยไปมากเสมอ ส่วน LEFT JOIN เรียงข้อมูลจากมากไปน้อยเสมอ',
    choice_d: 'INNER JOIN ใช้สำหรับลบข้อมูลซ้ำในตาราง ส่วน LEFT JOIN ใช้สำหรับแก้ไขโครงสร้างตาราง',
    correct_choice: 'A',
    explanation: 'LEFT JOIN จะแสดงทุกแถวของตารางด้านซ้ายแม้ตารางด้านขวาไม่มีคู่ตรงกัน (ค่าฝั่งขวาจะเป็น NULL)',
  },
  {
    domain: 'sql',
    difficulty: 'hard',
    question_text: 'เหตุใดคำสั่ง SELECT * FROM orders WHERE discount = NULL; จึงไม่คืนแถวที่ส่วนลดเป็นค่าว่างใน SQL?',
    choice_a: 'เพราะค่า NULL ไม่เท่ากับค่าใดแม้แต่ตัวมันเอง จึงต้องเขียนเป็น WHERE discount IS NULL',
    choice_b: 'เพราะเครื่องหมายเท่ากับใน SQL ใช้เปรียบเทียบได้เฉพาะข้อมูลชนิดข้อความเท่านั้น',
    choice_c: 'เพราะคอลัมน์ที่เป็นค่าว่างจะถูกระบบฐานข้อมูลซ่อนจากคำสั่ง SELECT * โดยอัตโนมัติ',
    choice_d: 'เพราะต้องใช้คำสั่ง GROUP BY discount ก่อนจึงจะสามารถตรวจสอบค่าว่างได้',
    correct_choice: 'A',
    explanation: 'ในตรรกศาสตร์แบบ 3 ค่า (3VL) ของ SQL การเปรียบเทียบด้วย = NULL จะให้ผลเป็น UNKNOWN จึงต้องใช้ IS NULL',
  },
  {
    domain: 'sql',
    difficulty: 'applied',
    question_text:
      'นักวิเคราะห์พบว่าตาราง sales_raw มีรายการซ้ำกันหลายแถว หากต้องการตรวจสอบด้วย SQL ว่าใบเสร็จ receipt_no ใดถูกบันทึกซ้ำเกิน 1 ครั้ง ควรใช้คำสั่งใด?',
    choice_a: 'SELECT receipt_no, COUNT(*) FROM sales_raw GROUP BY receipt_no HAVING COUNT(*) > 1;',
    choice_b: 'SELECT DISTINCT receipt_no FROM sales_raw WHERE COUNT(*) > 1 ORDER BY receipt_no;',
    choice_c: 'SELECT receipt_no FROM sales_raw WHERE receipt_no = receipt_no GROUP BY receipt_no;',
    choice_d: 'DELETE receipt_no, COUNT(*) FROM sales_raw WHERE COUNT(*) > 1;',
    correct_choice: 'A',
    explanation: 'การจัดกลุ่มด้วย GROUP BY receipt_no แล้วกรองด้วย HAVING COUNT(*) > 1 เป็นวิธีมาตรฐานในการหารายการซ้ำด้วย SQL',
  },
  {
    domain: 'sql',
    difficulty: 'applied',
    question_text:
      'ตาราง customers มีคอลัมน์ id และตาราง orders มีคอลัมน์ customer_id หากต้องการหาข้อมูลคำสั่งซื้อที่ "ไม่มีลูกค้าอยู่จริงในตาราง customers" (Orphan Records) ควรใช้ SQL รูปแบบใด?',
    choice_a: 'SELECT o.* FROM orders o LEFT JOIN customers c ON o.customer_id = c.id WHERE c.id IS NULL;',
    choice_b: 'SELECT o.* FROM orders o INNER JOIN customers c ON o.customer_id = c.id WHERE c.id IS NOT NULL;',
    choice_c: 'SELECT o.* FROM orders o RIGHT JOIN customers c ON o.customer_id = c.id WHERE o.id IS NULL;',
    choice_d: 'SELECT o.* FROM orders o CROSS JOIN customers c WHERE o.customer_id = c.id;',
    correct_choice: 'A',
    explanation: 'LEFT JOIN จาก orders ไป customers แล้วกรองแถวที่ c.id IS NULL จะพบคำสั่งซื้อที่อ้างอิงลูกค้าที่ไม่มีอยู่จริง',
  },

  // === Data Quality ===
  {
    domain: 'data_quality',
    difficulty: 'easy',
    question_text: 'มิติด้านคุณภาพข้อมูล "ความสมบูรณ์ของข้อมูล (Completeness)" หมายถึงข้อใด?',
    choice_a: 'ข้อมูลในฟิลด์สำคัญถูกกรอกครบถ้วน ไม่ขาดหายหรือเป็นค่าว่างโดยไม่จำเป็น',
    choice_b: 'ข้อมูลถูกจัดเก็บด้วยอัลกอริทึมการเข้ารหัสที่มีความยาวคีย์สูงสุด',
    choice_c: 'ข้อมูลทั้งหมดถูกย้ายจากฐานข้อมูลหลักไปเก็บไว้ในไฟล์รูปภาพทั้งหมด',
    choice_d: 'ข้อมูลมีขนาดไฟล์ใหญ่ที่สุดเท่าที่ระบบเครือข่ายจะรองรับได้ในหนึ่งวัน',
    correct_choice: 'A',
    explanation: 'Completeness วัดว่าข้อมูลที่จำเป็นต้องใช้มีอยู่ครบถ้วน ไม่ตกหล่นหรือเป็น NULL',
  },
  {
    domain: 'data_quality',
    difficulty: 'medium',
    question_text: 'ข้อมูลยอดขายประจำปีที่อัปเดตครั้งล่าสุดเมื่อ 3 ปีก่อน นำมาใช้วางแผนสต็อกสินค้าวันนี้ จัดว่าขาดคุณภาพด้านใดมากที่สุด?',
    choice_a: 'ความทันสมัยและความเป็นปัจจุบันของข้อมูล (Timeliness)',
    choice_b: 'ความสวยงามของการจัดวางสีในรายงานตารางสรุปผล',
    choice_c: 'ขนาดหน่วยความจำของเครื่องแม่ข่ายที่ใช้ประมวลผลข้อมูล',
    choice_d: 'จำนวนตัวอักษรที่ใช้ตั้งชื่อตารางในฐานข้อมูลเชิงโครงสร้าง',
    correct_choice: 'A',
    explanation: 'ข้อมูลที่ล้าสมัยไม่สะท้อนสถานการณ์ปัจจุบันถือว่าขาดคุณสมบัติด้าน Timeliness',
  },
  {
    domain: 'data_quality',
    difficulty: 'hard',
    question_text: 'เมื่อรวมข้อมูลลูกค้าจาก 2 สาขา พบว่าสาขาแรกเก็บเบอร์โทรเป็น "081-234-5678" แต่สาขาที่สองเก็บเป็น "66812345678" ปัญหานี้คือข้อบกพร่องด้านใด?',
    choice_a: 'ความสอดคล้องกันของรูปแบบข้อมูล (Consistency) ระหว่างแหล่งข้อมูล',
    choice_b: 'ความเร็วในการเชื่อมต่ออินเทอร์เน็ตของคอมพิวเตอร์ฝั่งผู้ใช้งาน',
    choice_c: 'การป้องกันการโจมตีระบบเครือข่ายด้วยไฟร์วอลล์ระดับองค์กร',
    choice_d: 'ความจุของฮาร์ดดิสก์ในการจัดเก็บไฟล์สำรองข้อมูลประจำสัปดาห์',
    correct_choice: 'A',
    explanation: 'รูปแบบมาตรฐานไม่ตรงกันระหว่างระบบ ทำให้จับคู่หรือวิเคราะห์ข้ามสาขาผิดพลาด เรียกว่าขาด Consistency',
  },
  {
    domain: 'data_quality',
    difficulty: 'applied',
    question_text:
      'ในการตรวจคุณภาพข้อมูลตารางพนักงาน พบคอลัมน์ age มีค่า -5 และ 250 ปะปนอยู่ หากต้องสร้าง SQL หรือกฎ Data Validation ก่อนนำเข้าข้อมูล ควรทำอย่างไร?',
    choice_a: 'กำหนดกฎตรวจช่วงค่าที่สมเหตุสมผล เช่น age BETWEEN 15 AND 80 และส่งแถวผิดปกติไปตรวจสอบ',
    choice_b: 'เปลี่ยนค่า age ที่ติดลบทั้งหมดให้เป็นศูนย์โดยไม่ต้องแจ้งผู้กรอกข้อมูล',
    choice_c: 'ลบตารางพนักงานทั้งหมดทิ้งแล้วสร้างใหม่ด้วยชนิดข้อมูลข้อความแทนตัวเลข',
    choice_d: 'ปล่อยค่าผิดปกติไว้ในระบบเพราะโปรแกรมแสดงผลกราฟจะปรับแก้ค่าเอง',
    correct_choice: 'A',
    explanation: 'การกำหนด Range Check (Validity) ช่วยกรองข้อมูลผิดปกติตั้งแต่ต้นทางและกักกันข้อมูลเพื่อแก้ไขได้ถูกต้อง',
  },

  // === Unstructured Data & Big Data ===
  {
    domain: 'unstructured',
    difficulty: 'easy',
    question_text: 'ข้อมูลในข้อใดจัดเป็น "ข้อมูลแบบไม่มีโครงสร้าง (Unstructured Data)"?',
    choice_a: 'ไฟล์ภาพถ่ายสินค้า คลิปเสียงสนทนาลูกค้า และข้อความแชทรีวิวอิสระ',
    choice_b: 'ตารางรหัสสินค้า ราคาต่อหน่วย และจำนวนคงเหลือในฐานข้อมูล SQL',
    choice_c: 'ตารางบันทึกเวลาเข้า-ออกงานที่มีคอลัมน์วันที่และเวลาตายตัว',
    choice_d: 'ข้อมูลตัวเลขยอดขายรายวันในรูปแบบคอลัมน์และแถวที่กำหนดชนิดไว้ชัดเจน',
    correct_choice: 'A',
    explanation: 'Unstructured Data ไม่มี Schema คอลัมน์และแถวตายตัว เช่น ภาพ เสียง วิดีโอ และข้อความอิสระ',
  },
  {
    domain: 'unstructured',
    difficulty: 'medium',
    question_text: 'หากองค์กรต้องการจัดเก็บข้อมูลทั้งไฟล์เอกสาร PDF, ภาพจากกล้องวงจรปิด และ Log การใช้งานระบบในขนาดใหญ่ ควรเลือกสถาปัตยกรรมใด?',
    choice_a: 'Data Lake หรือ Object Storage ที่รองรับข้อมูลหลากหลายรูปแบบก่อนประมวลผล',
    choice_b: 'ตารางสเปรดชีตบนเครื่องส่วนบุคคลเพียงไฟล์เดียวสำหรับทุกแผนก',
    choice_c: 'ตารางความสัมพันธ์แบบเข้มงวดที่ไม่รองรับไฟล์ไบนารีหรือข้อความยาว',
    choice_d: 'ระบบบันทึกข้อมูลลงในเอกสารข้อความล้วนโดยไม่แยกหมวดหมู่ไฟล์',
    correct_choice: 'A',
    explanation: 'Data Lake / Object Storage ออกแบบมาเพื่อเก็บข้อมูลแบบ Unstructured และ Semi-structured ปริมาณมากได้ดี',
  },
  {
    domain: 'unstructured',
    difficulty: 'applied',
    question_text:
      'ทีมพัฒนาต้องการดึงข้อมูลเฉพาะ "ข้อความรีวิวที่มีคำว่า ชำรุด หรือ ส่งช้า" จากเอกสาร JSON Log ขนาดใหญ่จำนวนมาก เพื่อนำไปสรุปปัญหา ควรเลือกใช้เครื่องมือลักษณะใด?',
    choice_a: 'ใช้ Document Query / Search Engine (เช่น Elasticsearch หรือ MongoDB Text Search) กรองตามเงื่อนไข',
    choice_b: 'เปิดไฟล์ JSON ด้วยโปรแกรมแก้ไขข้อความธรรมดาแล้วเลื่อนสายตาค้นหาทีละบรรทัด',
    choice_c: 'แปลงไฟล์ JSON ทั้งหมดให้เป็นรูปภาพ PNG แล้วพิมพ์ออกมาตรวจด้วยกระดาษ',
    choice_d: 'สุ่มอ่านข้อมูลเฉพาะ 10 บรรทัดแรกของไฟล์เพื่อเป็นตัวแทนข้อมูลทั้งระบบ',
    correct_choice: 'A',
    explanation: 'เครื่องมือค้นหาและสืบค้นข้อมูลกึ่งมีโครงสร้าง/ไม่มีโครงสร้างช่วยให้คัดกรองคำสำคัญใน Log ขนาดใหญ่ได้รวดเร็ว',
  },

  // === Data Security & Risk ===
  {
    domain: 'security',
    difficulty: 'easy',
    question_text: 'หลักการ "Least Privilege" ในการกำหนดสิทธิ์เข้าถึงข้อมูลหมายถึงข้อใด?',
    choice_a: 'ให้สิทธิ์ผู้ใช้เข้าถึงเฉพาะข้อมูลและคำสั่งที่จำเป็นต่อหน้าที่งานของตนเท่านั้น',
    choice_b: 'ให้สิทธิ์ผู้ดูแลระบบกับพนักงานทุกคนเพื่อความสะดวกในการทำงานร่วมกัน',
    choice_c: 'เปิดให้บุคคลภายนอกดาวน์โหลดตารางฐานข้อมูลได้โดยไม่ต้องยืนยันตัวตน',
    choice_d: 'ตั้งรหัสผ่านเข้าฐานข้อมูลเหมือนกันทุกบัญชีเพื่อให้จดจำได้ง่ายขึ้น',
    correct_choice: 'A',
    explanation: 'Least Privilege ลดความเสี่ยงจากความผิดพลาดและการรั่วไหลโดยจำกัดสิทธิ์ให้น้อยที่สุดเท่าที่จำเป็น',
  },
  {
    domain: 'security',
    difficulty: 'medium',
    question_text: 'เทคนิค "Data Masking" หรือการปิดบังข้อมูลส่วนบุคคล (เช่น เลขบัตรประชาชน) มีประโยชน์อย่างไรในการวิเคราะห์ข้อมูล?',
    choice_a: 'ช่วยให้นักวิเคราะห์ทำงานกับโครงสร้างข้อมูลจริงได้โดยไม่เปิดเผยตัวตนเจ้าของข้อมูล',
    choice_b: 'ช่วยเพิ่มความเร็วในการพิมพ์รายงานลงกระดาษให้เสร็จเร็วขึ้นสองเท่า',
    choice_c: 'ช่วยลบฐานข้อมูลเก่าทั้งหมดออกจากระบบโดยไม่สามารถกู้คืนกลับมาได้',
    choice_d: 'ช่วยเปลี่ยนชนิดข้อมูลตัวเลขทั้งหมดให้กลายเป็นไฟล์เสียงโดยอัตโนมัติ',
    correct_choice: 'A',
    explanation: 'Data Masking ป้องกันการรั่วไหลของข้อมูลส่วนบุคคล (PII/PDPA) ขณะยังคงใช้ทดสอบหรือวิเคราะห์เชิงสถิติได้',
  },
  {
    domain: 'security',
    difficulty: 'hard',
    question_text: 'การนำค่าที่ผู้ใช้กรอกมาต่อสตริงในคำสั่ง SQL โดยตรง เช่น "SELECT * FROM users WHERE id = " + userInput เสี่ยงต่อภัยคุกคามใด?',
    choice_a: 'SQL Injection ที่ผู้โจมตีแทรกคำสั่ง SQL เข้าไปขโมยหรือลบข้อมูลได้',
    choice_b: 'สายสัญญาณเครือข่ายเกิดความร้อนสูงจนทำให้เราเตอร์ปิดตัวเองอัตโนมัติ',
    choice_c: 'หน้าจอแสดงผลเบราว์เซอร์เปลี่ยนขนาดตัวอักษรให้ใหญ่ขึ้นโดยไม่ตั้งใจ',
    choice_d: 'ไฟล์ภาพโลโก้ของเว็บไซต์สูญเสียความคมชัดเมื่อเปิดบนหน้าจอมือถือ',
    correct_choice: 'A',
    explanation: 'ต้องใช้ Parameterized Queries / Prepared Statements เพื่อป้องกัน SQL Injection ไม่ให้คำสั่งถูกแทรกได้',
  },
  {
    domain: 'security',
    difficulty: 'applied',
    question_text:
      'แผนกการตลาดขอข้อมูลยอดซื้อรายเดือนไปวิเคราะห์ แต่ในตารางต้นฉบับมีชื่อ-นามสกุล เบอร์โทร และเลขบัตรประชาชนรวมอยู่ด้วย ควรออกแบบความปลอดภัยอย่างไร?',
    choice_a: 'สร้าง View หรือชุดข้อมูลที่ตัด/Mask คอลัมน์ระบุตัวตนออก และให้สิทธิ์ SELECT เฉพาะ View นั้น',
    choice_b: 'ส่งออกตารางทั้งหมดเป็นไฟล์ Excel แนบส่งทางแชทกลุ่มสาธารณะของบริษัท',
    choice_c: 'สร้างบัญชี Admin ฐานข้อมูลหลักให้พนักงานทุกคนเข้าใช้ร่วมกันโดยไม่บันทึก Log',
    choice_d: 'ปิดระบบการเข้ารหัสและการยืนยันตัวตนชั่วคราวเพื่อให้ดึงข้อมูลได้เร็วที่สุด',
    correct_choice: 'A',
    explanation: 'การใช้ View ที่ซ่อนข้อมูลส่วนบุคคลร่วมกับสิทธิ์อ่านอย่างเดียวสอดคล้องทั้งหลัก Least Privilege และ PDPA',
  },

  // === Electrical / Electronics ===
  {
    domain: 'electrical',
    difficulty: 'easy',
    question_text: 'ตามกฎของโอห์ม (V = I × R) หากวงจรมีความต้านทาน 10 โอห์ม และมีกระแสไหล 2 แอมแปร์ แรงดันตกคร่อมมีค่าเท่าใด?',
    choice_a: '20 โวลต์ (V)',
    choice_b: '5 โวลต์ (V)',
    choice_c: '12 โวลต์ (V)',
    choice_d: '8 โวลต์ (V)',
    correct_choice: 'A',
    explanation: 'คำนวณจาก V = I × R = 2 A × 10 Ω = 20 V',
  },
  {
    domain: 'electrical',
    difficulty: 'medium',
    question_text: 'เมื่อนำตัวต้านทาน 2 ตัวมาต่อแบบ "อนุกรม" ค่าความต้านทานรวมและกระแสที่ไหลผ่านตัวต้านทานแต่ละตัวเป็นอย่างไร?',
    choice_a: 'ความต้านทานรวมเท่ากับผลบวกของทั้งสองตัว และกระแสไหลผ่านเท่ากันทุกจุด',
    choice_b: 'ความต้านทานรวมลดลงครึ่งหนึ่ง และแรงดันตกคร่อมเท่ากันทุกตัวเสมอ',
    choice_c: 'กระแสไฟฟ้าจะหยุดไหลทันทีเมื่อมีตัวต้านทานมากกว่าหนึ่งตัวในวงจร',
    choice_d: 'ความต้านทานรวมน้อยกว่าตัวที่มีค่าน้อยที่สุด และกระแสแยกไหลไม่เท่ากัน',
    correct_choice: 'A',
    explanation: 'วงจรอนุกรมมีเส้นทางไหลของกระแสเพียงทางเดียว กระแสจึงเท่ากันทุกจุด และ R_total = R1 + R2',
  },
  {
    domain: 'electrical',
    difficulty: 'applied',
    question_text:
      'ช่างไฟฟ้าวัดแรงดันไฟฟ้าที่เต้ารับแล้วไม่มีไฟออก แต่เบรกเกอร์ย่อยอยู่ในตำแหน่ง ON ควรใช้มัลติมิเตอร์ตรวจสอบขั้นตอนใดต่อไปอย่างปลอดภัย?',
    choice_a: 'ตรวจวัดแรงดันเทียบกับสายนิวทรัล/กราวด์ที่ขั้วขาออกเบรกเกอร์ด้วยย่านวัด AC Volt',
    choice_b: 'ตั้งมัลติมิเตอร์ไปที่ย่านวัดความต้านทาน (Ω) แล้วจิ้มเข้ากับสายไฟที่มีแรงดันทันที',
    choice_c: 'ถอดสายดินของตู้ควบคุมออกทั้งหมดเพื่อทดสอบว่าเครื่องใช้ไฟฟ้าทำงานหรือไม่',
    choice_d: 'ใช้มือสัมผัสขั้วทองแดงโดยตรงเพื่อตรวจดูว่ามีกระแสไฟฟ้ารั่วในวงจรหรือไม่',
    correct_choice: 'A',
    explanation: 'การวัดวงจรที่มีไฟต้องใช้ย่าน AC Volt เสมอ ห้ามใช้ย่านวัดโอห์มหรือกระแสต่อขนานกับแหล่งจ่าย',
  },

  // === Networking ===
  {
    domain: 'networking',
    difficulty: 'easy',
    question_text: 'โปรโตคอลใดทำหน้าที่แจกจ่ายหมายเลข IP Address ให้อุปกรณ์ในเครือข่ายโดยอัตโนมัติ?',
    choice_a: 'DHCP (Dynamic Host Configuration Protocol)',
    choice_b: 'HTTP (Hypertext Transfer Protocol)',
    choice_c: 'SMTP (Simple Mail Transfer Protocol)',
    choice_d: 'FTP (File Transfer Protocol)',
    correct_choice: 'A',
    explanation: 'DHCP แจก IP, Subnet Mask, Default Gateway และ DNS ให้เครื่องลูกข่ายอัตโนมัติ',
  },
  {
    domain: 'networking',
    difficulty: 'applied',
    question_text:
      'เครื่องคอมพิวเตอร์ในห้องแล็บสามารถ Ping ไปยัง IP 8.8.8.8 ได้ แต่ไม่สามารถเปิดเว็บ www.example.com ได้ ปัญหาน่าจะอยู่ที่ส่วนใด?',
    choice_a: 'การตั้งค่า DNS Server หรือบริการแปลงชื่อโดเมนเป็น IP Address ขัดข้อง',
    choice_b: 'สาย LAN ของเครื่องคอมพิวเตอร์ขาดหรือการ์ดเครือข่ายเสียทั้งหมด',
    choice_c: 'พาวเวอร์ซัพพลายของเครื่องคอมพิวเตอร์จ่ายไฟให้เมนบอร์ดไม่เพียงพอ',
    choice_d: 'ฮาร์ดดิสก์ในเครื่องคอมพิวเตอร์ไม่มีพื้นที่ว่างสำหรับการเปิดหน้าเว็บ',
    correct_choice: 'A',
    explanation: 'Ping IP ภายนอกได้แสดงว่า Routing/Gateway ปกติ แต่เปิดชื่อโดเมนไม่ได้เกิดจาก DNS ไม่ทำงาน',
  },

  // === Programming ===
  {
    domain: 'programming',
    difficulty: 'easy',
    question_text: 'รหัสสถานะ HTTP ใดบ่งบอกว่า Client ส่งคำขอมาโดยยังไม่ผ่านการยืนยันตัวตน (Unauthorized)?',
    choice_a: '401 Unauthorized',
    choice_b: '200 OK',
    choice_c: '201 Created',
    choice_d: '304 Not Modified',
    correct_choice: 'A',
    explanation: 'HTTP 401 ใช้แจ้งว่าต้องยืนยันตัวตนก่อนเข้าถึงทรัพยากร ส่วน 200/201 คือสำเร็จ',
  },
  {
    domain: 'programming',
    difficulty: 'applied',
    question_text:
      'เมื่อเรียก API แล้วได้รับ JSON Array แต่หน้าเว็บแสดงผลผิดพลาดว่า "Cannot read properties of undefined (reading length)" สาเหตุที่เป็นไปได้มากที่สุดคือข้อใด?',
    choice_a: 'โครงสร้างข้อมูลที่ตอบกลับไม่มีคีย์ตามที่โค้ดคาดหวัง หรือยังเป็น undefined ก่อนข้อมูลโหลดเสร็จ',
    choice_b: 'สาย HDMI ที่ต่อหน้าจอมอนิเตอร์หลวมทำให้เบราว์เซอร์อ่านตัวเลขความยาวไม่ได้',
    choice_c: 'ระบบปฏิบัติการปิดกั้นการใช้ตัวแปรชนิดตัวเลขทั้งหมดในภาษาจาวาสคริปต์',
    choice_d: 'ไฟล์ CSS ของหน้าเว็บมีขนาดใหญ่เกินกว่าที่เบราว์เซอร์จะคำนวณความกว้างได้',
    correct_choice: 'A',
    explanation: 'ต้องตรวจสอบ Optional Chaining (?.) หรือค่าเริ่มต้น [] ก่อนอ่าน .length เพื่อป้องกัน Runtime Error',
  },
];

function detectMatchingDomains(corpus: string): DomainTag[] {
  const lower = corpus.toLowerCase();
  const scores: Array<{ domain: DomainTag; score: number }> = [];

  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS) as Array<[DomainTag, string[]]>) {
    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw.toLowerCase())) {
        score += kw.length >= 4 ? 2 : 1;
      }
    }
    if (score > 0) {
      scores.push({ domain, score });
    }
  }

  scores.sort((a, b) => b.score - a.score);
  return scores.map((s) => s.domain);
}

function extractCleanConcepts(objectives: string, title: string): string[] {
  const lines = objectives
    .split(/\r?\n|;|•/)
    .map((line) =>
      line
        .replace(/^(?:ผลลัพธ์การเรียนรู้ระดับรายวิชา|จุดประสงค์รายวิชา|สมรรถนะรายวิชา|คำอธิบายรายวิชา)\s*[:：]?\s*/g, '')
        .replace(/^\d+[.)]\s*/, '')
        .replace(/^(?:เข้าใจหลักการ|มีทักษะในการ|มีทักษะ|สามารถ|ประยุกต์ใช้|ประมวลความรู้เกี่ยวกับ)\s*/g, '')
        .trim()
    )
    .filter((s) => s.length >= 6 && !/^(?:มีเจตคติ|กิจนิสัย)/.test(s));

  return lines.length > 0 ? lines : [title];
}

export function selectVocationalQuestions(
  params: {
    subjectName: string;
    title: string;
    objectives: string;
    extraPrompt?: string;
    appliedMode?: boolean;
  },
  targetDiffs: QuestionDifficulty[]
): QuestionTeacher[] {
  const corpus = `${params.subjectName}\n${params.title}\n${params.objectives}\n${params.extraPrompt ?? ''}`;
  const matchedDomains = detectMatchingDomains(corpus);
  const concepts = extractCleanConcepts(params.objectives, params.title);

  const usedQuestions = new Set<string>();
  const results: QuestionTeacher[] = [];

  for (let i = 0; i < targetDiffs.length; i++) {
    const diff = targetDiffs[i];
    let picked: BankQuestion | undefined;

    if (matchedDomains.length > 0) {
      // Rotate through matched domains so exam covers SQL + Data Quality + Security + Unstructured evenly
      for (let offset = 0; offset < matchedDomains.length; offset++) {
        const targetDomain = matchedDomains[(i + offset) % matchedDomains.length];
        picked =
          CURATED_BANK.find(
            (q) => q.domain === targetDomain && q.difficulty === diff && !usedQuestions.has(q.question_text)
          ) ??
          CURATED_BANK.find((q) => q.domain === targetDomain && !usedQuestions.has(q.question_text));
        if (picked) break;
      }

      if (!picked) {
        picked = CURATED_BANK.find(
          (q) => matchedDomains.includes(q.domain) && !usedQuestions.has(q.question_text)
        );
      }
    }

    if (picked) {
      usedQuestions.add(picked.question_text);
      results.push({
        order_index: i + 1,
        question_text: picked.question_text,
        choice_a: picked.choice_a,
        choice_b: picked.choice_b,
        choice_c: picked.choice_c,
        choice_d: picked.choice_d,
        correct_choice: picked.correct_choice,
        explanation: picked.explanation,
        difficulty: diff,
      });
      continue;
    }

    // Natural concept-focused fallback for non-bank subjects (no meta-jargon)
    const concept = concepts[i % concepts.length];
    const shortConcept = concept.length > 48 ? `${concept.slice(0, 45)}...` : concept;
    const correctIdx = i % 4;
    const correctKey: ChoiceKey = (['A', 'B', 'C', 'D'] as const)[correctIdx];

    const stems: Record<QuestionDifficulty, string> = {
      easy: `ในรายวิชา ${params.subjectName} แนวปฏิบัติพื้นฐานข้อใดถูกต้องเกี่ยวกับเรื่อง "${shortConcept}"?`,
      medium: `เมื่อต้องการปฏิบัติงานเรื่อง "${shortConcept}" ให้ได้ผลงานตามมาตรฐาน ควรเลือกวิธีใด?`,
      hard: `หากพบข้อผิดพลาดระหว่างดำเนินงานด้าน "${shortConcept}" การแก้ไขใดตรงจุดและปลอดภัยที่สุด?`,
      applied: `กรณีศึกษาหน้างานอาชีวะ: หากได้รับมอบหมายให้รับผิดชอบงาน "${shortConcept}" ควรเริ่มดำเนินการอย่างไร?`,
    };

    const options = [
      `ตรวจสอบเงื่อนไขและมาตรฐานงาน "${shortConcept}" ให้ครบถ้วนก่อนลงมือปฏิบัติจริง`,
      `ข้ามขั้นตอนการตรวจสอบข้อมูลเบื้องต้นของ "${shortConcept}" เพื่อให้งานเสร็จเร็วขึ้น`,
      `เลือกใช้เครื่องมือหรือวิธีการที่ไม่ตรงกับข้อกำหนดของงาน "${shortConcept}"`,
      `สรุปผลการทำงานของ "${shortConcept}" โดยไม่เปรียบเทียบกับเกณฑ์ความถูกต้อง`,
    ];

    const rotated = [0, 1, 2, 3].map((slot) => options[(slot - correctIdx + 4) % 4]);

    results.push({
      order_index: i + 1,
      question_text: stems[diff],
      choice_a: rotated[0],
      choice_b: rotated[1],
      choice_c: rotated[2],
      choice_d: rotated[3],
      correct_choice: correctKey,
      explanation: `ข้อนี้ประเมินความรู้และการปฏิบัติเรื่อง "${shortConcept}" (แนะนำตั้งค่า Gemini/OpenAI API Key เพื่อสร้างโจทย์เฉพาะทางเชิงลึกได้ไม่จำกัด)`,
      difficulty: diff,
    });
  }

  return results;
}
