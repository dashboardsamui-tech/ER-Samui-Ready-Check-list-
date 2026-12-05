# ติดตั้ง ER Samui Daily Check (ฟรีทั้งหมด ใช้เวลาประมาณ 30–40 นาที ทำครั้งเดียว)

ระบบมี 2 ส่วน

* **หลังบ้าน** คือ Google Sheet ที่มี Apps Script อยู่ข้างใน ทำหน้าที่เก็บข้อมูลและตรวจสิทธิ์
* **หน้าแอป** คือไฟล์ในโฟลเดอร์นี้ เปิดผ่าน GitHub Pages เป็นลิงก์ https ให้ทีมเปิดบนมือถือได้

> ก่อนติดตั้งอยากลองกดดูก่อนก็ได้ ถ้าเปิดหน้าแอปโดยยังไม่แก้ `config.js` แอปจะอยู่ใน **โหมดทดลอง** เก็บข้อมูลในเครื่องนั้นเครื่องเดียว และมีบัญชีทดลองให้เลือก

ควรใช้ Gmail ของหน่วยงาน (ถ้ามี) เป็นเจ้าของ Sheet และ Google Cloud เพราะข้อมูลทั้งหมดจะอยู่ใน Drive ของบัญชีนั้น

---

## ขั้นที่ 1 สร้าง Google Sheet และใส่โค้ดหลังบ้าน

1. เปิด https://sheets.new ตั้งชื่อเช่น `ER Samui Daily Check – ข้อมูล`
2. เมนู **ส่วนขยาย (Extensions) › Apps Script**
3. ในไฟล์ `Code.gs` ที่มีอยู่ ลบโค้ดทั้งหมด แล้ววางเนื้อหาจากไฟล์ `apps-script/Code.gs`
4. กด **+ › Script** ตั้งชื่อ `Core` แล้ววางเนื้อหาจาก `apps-script/Core.gs`
5. กดไอคอนเฟือง **Project Settings** ติ๊ก "Show appsscript.json manifest file in editor" กลับไปที่ Editor เปิด `appsscript.json` แล้ววางเนื้อหาจาก `apps-script/appsscript.json`
6. กด 💾 บันทึก

## ขั้นที่ 2 สร้าง Google Client ID (ใช้กับปุ่ม "เข้าสู่ระบบด้วย Google")

1. เปิด https://console.cloud.google.com แล้วสร้าง Project ใหม่ เช่น `er-ready`
2. เมนู **APIs & Services › OAuth consent screen** (หรือ Google Auth Platform › Branding)
   * User type: **External**
   * App name: `ER Samui Daily Check` · User support email และ Developer contact: อีเมลของคุณ
   * ไม่ต้องเพิ่ม scope ใดๆ
   * ที่ **Audience** กด **Publish app** ให้เป็น *In production* (ถ้าค้างไว้ที่ Testing จะเข้าได้เฉพาะอีเมลที่เพิ่มเป็น test user)
3. เมนู **Credentials › Create credentials › OAuth client ID**
   * Application type: **Web application**
   * Authorized JavaScript origins: `https://dashboardsamui-tech.github.io` (ไม่มี / ต่อท้าย ไม่มีชื่อ repo)
   * กด Create แล้วคัดลอก **Client ID** (ลงท้ายด้วย `.apps.googleusercontent.com`)

## ขั้นที่ 3 ตั้งค่าและรัน setup

1. กลับไปที่ Apps Script › **Project Settings › Script properties › Add script property** เพิ่ม 2 ค่า
   * `GOOGLE_CLIENT_ID` = Client ID จากขั้นที่ 2
   * `ADMIN_EMAIL` = Gmail ของคุณ (จะเป็น Admin คนแรก)
2. กลับไปที่ Editor เลือกฟังก์ชัน **setup** ที่แถบด้านบน แล้วกด **Run**
3. Google จะขอสิทธิ์ › เลือกบัญชี › ถ้าขึ้น "Google hasn't verified this app" ให้กด **Advanced › Go to … (unsafe)** › **Allow** (เป็นสคริปต์ของคุณเอง)
4. ดูที่ Sheet จะมีแท็บ Users, Assign, Records, Audit, Config เพิ่มขึ้นมา

## ขั้นที่ 4 เปิดใช้หลังบ้าน (Deploy)

1. Apps Script › **Deploy › New deployment** › ไอคอนเฟือง เลือก **Web app**
   * Execute as: **Me**
   * Who has access: **Anyone**
2. กด Deploy แล้วคัดลอก **Web app URL** (ลงท้ายด้วย `/exec`)
3. ทดสอบ: เปิด URL นั้นในเบราว์เซอร์ ต้องเห็น `{"ok":true,"app":"ER Ready",...}`

> "Anyone" หมายถึงใครก็เรียกที่อยู่นี้ได้ แต่ทุกคำขอต้องมีการยืนยันตัวตนจาก Google และต้องเป็นผู้ใช้ที่ Admin อนุมัติแล้ว ถึงจะอ่านหรือเขียนข้อมูลได้

## ขั้นที่ 5 เปิดหน้าแอปบน GitHub Pages

1. ที่ repo `ER-Samui-Ready-Check-list-` บน GitHub (https://github.com/dashboardsamui-tech/ER-Samui-Ready-Check-list-) › **Settings › General** เลื่อนลงล่างสุด › **Change visibility › Make public**
   (ถ้าตั้งเป็น Public ไว้แล้วข้ามข้อนี้ได้)
2. **Settings › Pages** › Source: **Deploy from a branch** › Branch: `main` / `(root)` › Save
3. แก้ไฟล์ `config.js` บน GitHub (กดรูปดินสอ) ใส่ค่า
   ```js
   API_URL: 'https://script.google.com/macros/s/....../exec',
   GOOGLE_CLIENT_ID: '1234-abc.apps.googleusercontent.com'
   ```
   แล้วกด Commit changes
4. รอ 1–2 นาที เปิด **https://dashboardsamui-tech.github.io/ER-Samui-Ready-Check-list-/**

## ขั้นที่ 6 ทดสอบกับทีม

1. เข้าสู่ระบบด้วย Gmail ที่ตั้งเป็น `ADMIN_EMAIL` จะเข้าเป็น Admin ได้ทันที
2. ให้เพื่อนในทีมเปิดลิงก์เดียวกัน › เข้าสู่ระบบด้วย Gmail ของตัวเอง › กรอกชื่อ › ส่งคำขอ
3. Admin เปิด **Admin › ผู้ใช้และสิทธิ์** › กดอนุมัติ › เพื่อนกด "ตรวจสอบอีกครั้ง"
4. บนมือถือ กดเมนูของเบราว์เซอร์ › **เพิ่มลงในหน้าจอหลัก (Add to Home Screen)** จะได้ไอคอน ER Daily Check เหมือนแอป

---

## เมื่อมีโค้ดเวอร์ชันใหม่

* **หน้าแอป** อัปเดตบน GitHub แล้วมือถือได้ของใหม่เองเมื่อเปิดแอปครั้งถัดไป
* **หลังบ้าน** วางโค้ดใหม่ใน Apps Script › **Deploy › Manage deployments** › ✏️ › Version: **New version** › Deploy (URL เดิม ไม่ต้องแก้ config.js)

## แก้ปัญหาที่พบบ่อย

| อาการ | วิธีแก้ |
|---|---|
| ปุ่ม Google ไม่ขึ้น / ขึ้น "origin not allowed" | ตรวจ Authorized JavaScript origins ต้องเป็น `https://dashboardsamui-tech.github.io` เป๊ะๆ รอ 5 นาทีหลังแก้ |
| "Client ID ไม่ตรงกับที่ตั้งไว้" | `GOOGLE_CLIENT_ID` ใน Script properties กับใน `config.js` ต้องเป็นค่าเดียวกัน |
| "ไม่พบชีต … กรุณารัน setup()" | รันฟังก์ชัน setup ในขั้นที่ 3 |
| เชื่อมต่อหลังบ้านไม่ได้ | ตรวจว่า `API_URL` ลงท้าย `/exec` และ Deploy เป็น Who has access: Anyone |
| แก้โค้ดหลังบ้านแล้วไม่เปลี่ยน | ต้อง Deploy เป็น New version ทุกครั้ง |
