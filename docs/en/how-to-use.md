---
description: "Step-by-step guide to Moje Rute: sign-in, importing your full Strava and Garmin history, the map, route card, navigation, stats and privacy, in plain words."
---

# How to use the app (step by step)

This guide is for you if you use Strava, Garmin Connect or Komoot and don't care about the technical details. There is nothing to install or set up: the app runs in the browser on your computer and phone. From the docs you get back to the app by clicking **Open App** in the top header bar.

!!! tip "In short: from zero to a map of all your routes in ten minutes"
    1. [Open the app](../../../app/?app=1&lang=en) and click **Sign in with Google**.
    2. On Strava or Garmin, request an export of all your data and download the ZIP file.
    3. In the app click **Upload**, drop in the whole ZIP and click **Upload to app**.
    4. See all your routes on one map, plus records and stats.

## How it differs from Strava

Moje Rute **does not record** activities and is not a social network. You record rides and hikes as before (watch, bike computer, Strava on your phone) and import them here as files. In return you get a personal archive of your whole history on one map, with no subscription, ads or followers.

| What you know from Strava | In Moje Rute |
| :--- | :--- |
| Activity feed | **Overview**: latest routes, this week, month and year |
| Recording activities | No recording. Record as before, import the files here |
| Kudos, comments, followers | None. Only you see your routes |
| Personal heatmap | **Heatmap** button, free, computed on your device |
| Segments | No segments. When you ride the same route more than once, the route card shows your fastest pass and compares all passes |
| Fitness & Freshness | Stats, **Training & HR** tab: Fitness, Fatigue and Form |
| Gear | Gear from your Strava export with distance, in the **Goals & Gear** card |
| Routes for navigation | **Planned routes** from GPX files (e.g. Komoot) and **Follow route** on your phone |
| Subscription | Everything is free |

## 1. First launch: where your routes will live

The first time you open the app it asks **Where would you like to store your routes?**

* **Sign in with Google (recommended):** routes are saved in the app's hidden folder on your Google Drive, and you see them on every device where you sign in with the same account. The app only sees that one folder, never your other files, and the folder doesn't show up among your files on Drive.
* **Continue without signing in:** routes stay only in this browser on this device. If you clear browser data or switch devices, the routes are gone unless you made a copy (**Export JSON**, see chapter 10).
* **Changed your mind?** You can sign in any time with **Sign in with Google** in the **Route database** card. If the browser already holds routes, the app asks whether to save them to your account (**Save existing routes to this account**).
* **Next visit:** your routes show up straight away from the browser. To sync with Google Drive, click **Sync with Drive** in the **Route database** card (above it says *Google Drive linked (local view)*). It is one click and asks for no password or new consent if your browser is already signed in to Google.
* **Just looking?** The [Demo](../../../app/?demo=1&lang=en) shows sample routes without signing in and never touches your data.

## 2. Bring your activities over

All files are processed on your device. They are not sent to our server (we don't have one), and if you are signed in, they are saved to your Google Drive.

### Full history from Strava

1. Open *strava.com* on a computer (the Strava mobile app can't export).
2. Click your name in the top right, then *Settings → My Account*, and under *Download your account* click *Get Started* and *Request download*.
3. Strava emails you a link (it can take a few hours). Download the ZIP file (`export_….zip`) and **don't unzip it**.
4. In Moje Rute click **Upload** (the **+** button in the top bar), drag the ZIP into the window or click the box and pick the file.
5. Click **Upload to app** and wait for the message with the number of imported routes. A large archive takes a few minutes; keep the tab open.

From the Strava archive the app keeps activity names, sport (road, gravel, MTB, hiking, walking), the *Commute* flag and gear. Running, swimming and other unsupported activities are skipped automatically.

### Full history from Garmin Connect

1. On a computer open your Garmin account (*Account → Data Management → Export Your Data*) and click *Request Data Export*.
2. Garmin emails you a link. It usually arrives within a day or two, but long histories can take longer.
3. Download the ZIP and drop it into **Upload** just like the Strava archive.
4. If the Garmin archive is larger than 4 GB and the browser can't open it, unzip it on your computer and in **Upload** select all `UploadedFiles_…_Part….zip` files from the `DI_CONNECT/DI-Connect-Uploaded-Files` folder at once.

### A single activity or route

* **Strava:** on the website open the activity, click *⋯* and then *Export GPX* or *Export Original*.
* **Garmin Connect:** on the website open the activity, click the gear icon and then *Export to GPX* or *Export Original*.
* **Komoot:** open the tour and choose *Export GPS File* (`.gpx`).
* **Any device:** drop `.gpx`, `.fit`, `.tcx`, `.kml` and `.kmz` files into **Upload**.

### From your phone

* **Android:** once you install the app (**Install** button), **Moje Rute** appears in the **Share** menu of other apps (Files, Gmail, WhatsApp, Komoot). The shared file opens in the **Upload** window and you click **Upload to app**.
* **Strava and Garmin Connect on mobile** share only a link, not a file. Export the GPX on their website (see above), then share it to **Moje Rute** or pick it in **Upload**.
* **iPhone and iPad:** save the file to the *Files* app (*Save to Files*), then pick it in **Upload**.

### What the fields in the Upload window mean

* **Storage mode:** *Completed activity* for something you have already done, *Planned route* for a route you still plan to do (e.g. from Komoot). When you pick a single `.gpx` or `.kml` file without timestamps (typically a planned route), the app suggests *Planned route* by itself. If you already chose the storage mode yourself, the suggestion does not change it. Want it as completed anyway? Choose *Completed activity* and enter the date.
* **Route name:** fill it in only when importing a single file with a single route. If left empty, the name from the file is used. A GPX file with multiple routes without timestamps shows a route picker when importing into the browser; when you select two or more, choose whether to import each separately or merge them into one route. They are merged in file order; if parts are more than 3 km apart, the app warns you before merging and you can cancel. Such parts stay separate on the map, and the gap between them does not count towards the distance; if you also send the route to Garmin, Garmin joins them with a straight line.
* **Activity type:** the app detects the sport from the file. If you change it by hand, the chosen sport applies to every file in that import, so leave the suggested one for a full archive.
* **No file on hand?** Click **Load 3 sample routes** to try the app. Sample routes are never saved to Google Drive, and you remove them with **Remove sample routes** in the **Route database** card.

!!! note "Importing the same archive twice is fine"
    The app recognises routes it already has and skips them. So later you can import a newer Strava or Garmin export without worrying about duplicates.

## 3. Finding your way around

The app has three main views. On a computer they are in the top bar, on a phone in the bottom bar.

* **Overview:** your home page, similar to the Strava feed.
* **Route Map** (**Map** on a phone): all routes on a big map, with filters and layers. Routes you still plan to do are here too.
* **Stats:** detailed charts, records and training.

Buttons in the top bar (on narrower screens only the icon shows):

* **Heatmap** (flame icon) and **Squares** (grid icon): special map views, described in chapter 5.
* **Upload** (the **+** button): import files.
* **My location** (crosshair icon): centres the map on where you are.
* **km / mi** and **HR / EN**: units and language. Your data doesn't change, only how it is shown.
* **Theme** (sun icon) and **?** (Help with a short guide and a link for reporting bugs).
* **Install**: appears in Chrome and Edge on computers and Android. The app then opens as a separate app, without the address bar. On iPhone in Safari use **Share → Add to Home Screen**.

On a phone the top bar changes with the view: **Heatmap** and **Squares** are in the **Map** view (while the **Maps** basemap picker sits as a floating pill on the map itself), and **?** is in **Overview** and **Stats**. You open the **km / mi**, **HR / EN**, **Theme** and **Install** buttons and the **Route database**, **Activity summary** and **Goals & Gear** cards with the **☰** (Menu) button in the top left of **Overview** and **Stats**.

## 4. Overview: your home page

* **Route database:** how many routes you have and where they are stored, the upload button, Google sign-in and the **Export JSON**, **Clear local** and **Privacy zones & Work** tools.
* **Activity summary:** this week, this month and this year by activity type. The switch picks **Distance**, **Time** or **Calories**, and **Details** opens Stats.
* **Map at the top:** all routes at once. **All** shows every route, **No commutes** hides commute rides, **Commuting** shows only them (drawn in purple), and **Full map** opens the **Route Map** view. These buttons and the buttons above the route list always stay in sync.
* **Route list:** the buttons above the list (**No commutes**, **All**, **Commuting**, **Road**, **Gravel**, **MTB**, **Cycling**, **Hiking**, **Walking**, **Planned**) filter the list and the map above it, and **All** is selected at the start. In the search box you can type part of a name, place, gear or a date, and use the dates to limit the period.
* **Place (10 km):** type a place in the search box (e.g. *Samobor*) and click the button. Routes passing within 10 km of that place are shown. **On map** shows and zooms the matching routes on the map at the top.
* **Route card in the list:** name, gear, weather and the key numbers. On cycling routes the **Commuting** checkbox adds or removes the commute tag in one click (it does not change the activity type). The icons on the right open the route on the map, in the **3D Cube** or in the **Flyover**, and **Share** opens that route's PNG card straight away, without switching to the map.
* **My stats:** total number of activities, distance, elevation gain and hours, plus your latest routes.
* **Goals & Gear:** yearly distance goal (change it with the pencil), cycling Eddington number and active gear. An Eddington number of **E8** means you have 8 days with at least 8 km on the bike; the higher it gets, the harder it is to raise.

## 5. Route Map

* **Quick filters** (buttons in the top left of the map): **Completed** shows routes you have done, **Planned** the ones you still plan to do, and **+ Planned** adds planned routes to the map alongside completed ones.
* **Left panel** (on a phone the **Filters** button): **Completed** or **Planned** routes, switching activity types on and off by clicking a tile (**Road**, **Gravel**, **MTB**…), quick picks **All**, **Bike only** or **Foot only**, search, years and dates. **Clear** resets the search, and **Fit view** zooms the map to all shown routes.
* **Basemap:** the floating **Maps** pill button in the top-right corner of the map (next to `+`/`-` zoom controls; on a narrow phone only the layers icon shows) opens the basemap menu (**Google Map**, satellite, terrain, **CyclOSM** for cycling trails, topographic and dark maps) and remembers your choice.
* **Route planner:** the **Plan route** button in the left panel opens the built-in planner right on top of your routes, heatmap and explorer squares.
* **Public layers:** the **MTB trails**, **Hiking** and **Cycling** buttons show officially waymarked trails, and **Public GPS** shows anonymous tracks from other people on OpenStreetMap, handy for discovering unmarked trails.
* **Heatmap:** how often you have been somewhere. The stronger the colour, the more often you ride or walk there. It respects the filters, so you can e.g. look at MTB only.
* **Squares:** the map split into squares of 1.5 to 2 km (like *Explorer* squares in VeloViewer or StatsHunters). You see how many squares you have visited, the biggest connected group and the **Max Square**, the largest filled square made of visited squares.
* **Clicking a route** on the map or in the list opens the route card.

## 6. Route card

The route card is what a single activity page is on Strava. On a computer it sits on the right; on a phone it opens from the bottom and you swipe it down to close.

* **Header and numbers:** date, gear, weather that day, distance, duration, speed (pace for walking and hiking), elevation gain, heart rate and calories.
* **Elevation profile and climbs:** climbs are categorised like in cycling races (**Cat. 4** easiest, **Cat. 1** and **HC** hardest). Clicking a climb zooms the map to it.
* **Repeated routes:** if you have done the same route at least twice, the card shows how many times, the fastest pass and a **Compare all** button. Clicking a table row or chart dot highlights the pass and opens a detail popover (clicking outside closes it), **Open on map ↗** jumps back to the map, and when reverse passes exist you can switch to **Both directions** in the header.
* **Follow route:** navigation along the route out on the trail (see chapter 7).
* **3D Cube:** a block of terrain around the route that you can rotate, pan (right-click or the **Pan** button) and zoom, with steep slopes highlighted. The **Share** button in its header sends the current 3D view to the PNG card. The **3D Cube** and **Flyover** need an internet connection.
* **Flyover:** an animated camera flight along the route, with speed, gradient and markers for the summit and top speed.
* **Share:** creates a PNG image of the route in your browser (nothing is sent to a server): a map with the track, the key numbers and an elevation profile with climb labels. You pick the basemap (**OSM**, **Topo**, **Satellite**, **Dark** or **3D Cube**; if no 3D view of that route has been captured yet, the 3D Cube opens) and the format (**16:9** or **1:1**), then download or share the image. The start and end of a route inside a privacy zone are not shown on the image.
* **Discover places & POIs** and **Surface (OSM):** points of interest along the route and an estimate of how much of it is asphalt, gravel, forest road or trail. They only run when you click them.
* **HR Zones:** time in zones Z1–Z5, if the route has heart rate.
* **Start:** opens Google Maps with directions to the start of the route.
* **Download GPX:** a file for your watch, bike computer or another app.
* **Offline map:** saves the map along the route for places without signal.
* **Edit:** change the name, activity type and the **Commute** flag (commute ride). A route stored in the browser or on Google Drive can be switched to *Planned route* (it leaves the statistics and moves to **Planned**) and back to completed by choosing an activity type. Sample routes in the demo view can't be edited.
* **⇄ Reverse**, **Similar routes** and **Zoom:** reverse the route direction, a Google search for similar routes and zooming the map to the route.
* **Delete:** deletes the route from the browser and, if you are signed in, from Google Drive.

## 7. Planned routes and navigation on the trail

1. You can draw a route directly in the built-in **Route planner** (**Route Map → Plan route**) or in an external tool (Komoot, RideWithGPS, Strava routes) and import it as `.gpx`.
   - In **Route planner**, pick a profile (**MTB**, **Gravel / Trekking**, **Road**, **Hiking**) or **Straight** for off-trail segments. Click the map to add points, click an existing line to insert a via-point, drag markers to adjust, or right-click to remove a point. Changing the profile recalculates every segment except straight ones. Hovering the elevation profile shows the exact elevation above the cursor and the matching spot on the map. Click **Save planned** to store it in the browser/Google Drive (and optionally send it to **Garmin Connect** on self-hosted instances), or download it as **GPX**. If the start or end lies inside your privacy zone, the app warns you before saving in the browser that this part will be cut off; download the full route as **GPX** instead.
2. If importing an existing file, choose the *Planned route* storage mode in **Upload** (for a `.gpx` or `.kml` without timestamps the app suggests it by itself).
3. The route appears on the map when you pick **Planned**, separate from completed activities.
4. While you are on Wi-Fi, open the route and click **Offline map**, so the map works without signal.
5. On the trail open the route and click **Follow route**. Allow location access when the browser asks.
6. The app follows your position, shows turn arrows and warns you when you are more than 50 m off the route. The screen stays on meanwhile. You end navigation with the **Stop navigation** button (the square).

!!! warning "Follow route does not record an activity"
    Navigation only shows where you are relative to the route. Keep recording the activity with your watch, bike computer or Strava and import it afterwards. On longer trips expect higher phone battery use.

## 8. Stats

Stats has seven tabs:

1. **Summary:** week, month, year or all time, with a day-by-day or month-by-month table and a hierarchical breakdown by activity type (**Cycling (all)** with *MTB*, *Gravel*, *Road*, *General / City* subtypes, plus separate **Hiking** and **Walking** and a **No commutes** toggle). Use the arrows to move between periods.
2. **Years & Months:** distance charts by year and month with separate cards and colours for *Cycling (all)* (plus cycling subtype filters), *Hiking* and *Walking*. Clicking a card filters the charts.
3. **Calendar:** the whole year as a grid of days, so you see when you were active.
4. **Records & YTD:** separate records for cycling (all or by *MTB*, *Gravel*, *Road*, *General / City*), hiking and walking, plus longest streak of consecutive days, Eddington number and this year compared with previous years up to the same date.
5. **Analysis & Trends:** which weekdays and months are your most active, ride lengths, weather extremes and your 10 toughest tours.
6. **Training & HR:** similar to Strava's *Fitness & Freshness*. **Fitness** shows long-term fitness, **Fatigue** the load of the last few days, and **Form** the difference (positive means rested). For more accurate zones, enter your maximum and resting heart rate.
7. **Gear:** distance per bike and shoes plus service intervals for parts.

## 9. Privacy: hide your home and work

Like Strava's hiding of activity start and end points, here you set **privacy zones**: circles around your home or work inside which part of the track is cut off before saving.

1. On the map in **Overview**, pan and zoom so the place you want to hide (e.g. your home) is right in the centre.
2. In the **Route database** card click **Privacy zones & Work**.
3. Click **Use map center** (or type the coordinates) and choose *Privacy zone only* or *Work place (+ privacy zone)*.
4. Enter a name, change the radius if you like (default 300 m) and click **Add location**.
5. For routes imported before that, click **Apply privacy zones** in the **Route database** card. New routes are trimmed automatically.

* A **Work place** is also a privacy zone and automatically marks rides that start or end there as **Commuting**.
* Zones are remembered only in this browser. On another device set them up again before importing.
* Only you see your routes anyway. Zones are extra protection, e.g. when you share a screenshot.

## 10. Multiple devices, backup and deleting

* **Syncing:** when you are signed in, every import, edit and delete is saved to Google Drive automatically. The **Sync** button in the **Route database** card pulls the latest state by hand.
* **New device:** open the app and sign in with the same Google account. Your routes are pulled from Drive.
* **Signing out:** on a shared or borrowed computer click **Sign out**, then **Delete from this device**. Routes on Google Drive stay.
* **Backup:** **Export JSON** saves all routes from the browser into one file you can import again later.
* **Deleting:** **Clear local** deletes routes from the browser only, and **Delete all routes from Google Drive** permanently deletes everything the app saved to your Drive.

More on what is stored where: [Privacy & Google Drive](privacy-and-google-drive.md).

## 11. Frequently asked questions

* **I don't see my routes on another device.** Check that you are signed in with the same Google account, then click **Sync**.
* **The import skipped some activities.** Running, swimming and other unsupported sports, activities without GPS (e.g. an indoor trainer) and routes you already have are skipped. The message after the import shows how many.
* **A route is in the wrong category.** Open it, click **Edit**, pick the activity type and **Save changes**.
* **After importing, the map or list is empty.** A filter or search is probably on. Click **All** and **Clear**.
* **The app asks me to sign in again.** That is on purpose: access to your Drive is not stored permanently. After reopening the page click **Sync with Drive** in the **Route database** card, and if it says **Sign in again**, click that button.
* **Can I get automatic Garmin sync?** Not in this app, because it would need a server holding your Garmin data. Import newer activities as files from time to time. If you run your own server, you can use the [Self-Hosted Setup](self-hosted.md).
* **Is it really free?** Yes. No ads, no subscription, no locked features.
* **I found a bug or have an idea.** Click **?** and then **Report a bug or idea**.

For a list of all features in one place see the [User Guide](user-guide.md).
