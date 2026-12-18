# Aloha ʻĪlio Rescue — Adopt a Dog app

A phone-friendly app where people can browse adoptable dogs, see a **Dog of the Day**, send an
"I'm interested" inquiry, read rescue news (adoptions, volunteer calls, wish lists) and find upcoming
adoption events. It works on iPhone and Android: open the link in
Safari or Chrome and choose **Add to Home Screen**.

Everything is managed from one **Google Sheet**. Nobody needs to touch code after setup.

---

## For the rescue team: day-to-day

### Add a new dog
1. Open the **Aloha ʻĪlio App** sheet (in the Google Sheets app on a phone, or on a computer).
2. On the **Dogs** tab, fill in a new row: Name, Sex, Age, Size, Breed, Good with kids/dogs/cats, a short
   **Tagline** ("Gentle giant who loves the ocean") and the **Story**.
   *Status* and *Date added* fill themselves in.
3. **Photos:** in the Google Drive app, open the folder **Aloha Ilio App – Dog Photos**, make a new folder with
   **exactly the dog's name** (for example `Mochi`), and upload pictures into it.
   To pick the first photo, start its file name with `main` or `1`.

The dog shows up in the app within about 5 minutes. (Editing the sheet refreshes it right away; new photos
can take up to 5 minutes.)

### When a dog gets adopted
Change **Status** to **Adopted**. The dog comes off the app. (Pick *Adoption pending* to keep them listed
with a "pending" tag, or *Hidden* to take them off for any other reason.)

### Dog of the Day
Tick **Feature** for the dogs you want in the spotlight. They take turns, one per day. If no dogs are
ticked, every available dog takes a turn. Tick **Waiting longest** to add a "Waiting longest" tag to that dog.

### Adoption events
On the **Events** tab, add a row with: Title, Date, Start time, End time, Place, Address, Details and an
optional Link. Past events drop off on their own. When an event is 30 days away or less, a banner appears at the
top of the app.

### News (happy tails, volunteers, wish lists)
- **Adoptions post themselves:** when a dog's Status is changed to **Adopted**, a "*Name* found a home! 🎉"
  post with the dog's photo appears on the **News** tab automatically. To brag a little, type a line in the
  *Text* column ("Went home with the Silva ʻohana in Hilo!"). To skip a post, delete its row.
- **Anything else:** add a row on the **News** tab with a Date, a Kind (*Volunteer*, *Wish list*,
  *Announcement*), a Title and the Text. Add a sign-up or info link in *Link* if there is one.
- **Photo (optional):** paste a Google Drive or web link in *Photo*, or put a dog's name in *Dog* to use
  that dog's main photo.
- Tick **Pin** to keep a post at the top, like an ongoing volunteer call.
- The newest post also shows on the home screen for 3 weeks.

### Favorites (nothing to manage)
Visitors can tap ♡ on any dog to save it. Favorites are kept on their own phone, so nobody signs up and
the rescue stores nothing. The **♥ My favorites** filter shows their saved dogs, with a button to ask about all
of them in one inquiry. If a favorite is marked Adopted, the next time they open the app it tells them
"Good news: your favorite *Name* found a home!"

### Inquiries
Every inquiry is emailed to the office team and saved on the **Inquiries** tab. Hit **Reply** on the
email to answer the person directly. Use the *Follow-up* column for notes.

---

## Features that help dogs get adopted
- **Apply to adopt** on every dog opens that dog's own ShelterLuv application, already filled in with the dog.
- **Share** makes a ready-to-post picture of the dog (photo, name, details, QR code) for Facebook, Instagram or texting.
- **Kennel cards:** tap *Print kennel cards* at the bottom of the app. You get two cards per page, each with a QR code
  that opens that dog's page. Tape them to kennels at adoption events.
- **Foster me** on every dog sends a foster request to the office email (marked *Foster* on the Inquiries tab).
- **Off-island flight costs** show on every dog, based on weight.
- **Long-stay dogs** (in care 120+ days, or ticked *Waiting longest* on the Spotlight tab) get a tag, their own filter,
  and the Dog of the Day spotlight every other day.

---

## One-time setup (about 20 minutes)

### 1. The Google Sheet
1. Sign in to the rescue's Google account (so the sheet belongs to the rescue) and create a new Google Sheet
   named **Aloha ʻĪlio App**.
2. **Extensions › Apps Script**. Delete what's there, paste in everything from `apps-script/Code.gs`, and
   check the settings at the top (`NOTIFY_EMAIL` is where inquiry emails go). Click **Save**.
3. In the toolbar, choose the function **setup** and click **Run**. Google will ask for permission
   (Sheets, Drive, sending email); approve it. This makes the Dogs, Events, News and Inquiries tabs and the photo folder.
4. **Deploy › New deployment** › gear icon › **Web app**.
   - *Execute as:* **Me**
   - *Who has access:* **Anyone**
   Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

### 2. The app on GitHub
1. Create a new repository named `aloha-ilio-adopt` and upload every file in this folder (keep the
   `icons` folder).
2. Open `index.html`, find `SCRIPT_URL: ""` near the top, and paste the Web app URL between the quotes.
   Check the email, phone and links below it.
3. **Settings › Pages** › Source: *Deploy from a branch* › Branch: `main` / root › **Save**.
   After a minute the app is live at `https://YOUR-USERNAME.github.io/aloha-ilio-adopt/`.
4. Optional: paste that address into `APP_URL` in the Apps Script, so inquiry emails link to the dog, then
   **Deploy › Manage deployments › Edit › New version**.

Until `SCRIPT_URL` is filled in, the app shows sample dogs with drawn placeholder pictures, and the form
doesn't send anything.

### Changing the Apps Script later
After any change to the script, use **Deploy › Manage deployments › Edit (pencil) › Version: New version
› Deploy**. That keeps the same URL.

---

## Files
| File | What it is |
|---|---|
| `index.html` | The whole app (settings at the top) |
| `manifest.webmanifest`, `icons/` | Home-screen icon and name |
| `sw.js` | Lets the app open with a weak signal |
| `apps-script/Code.gs` | Google Sheet backend: serves the dogs and events, receives inquiries |
