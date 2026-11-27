# Island Stock on Render

Deploy this folder to make the website available at one HTTPS address. The web service serves the existing interface and a Node.js/Express API. PostgreSQL holds the shared inventory, user accounts, and movement history.

## 1. Put the files on GitHub

1. Extract the ZIP on your computer. Open the folder that contains `render.yaml`, `package.json`, and the `public` folder.
2. Sign in to GitHub and create a new private repository named `island-stock`. On the new repository's setup page, select **uploading an existing file**. In a repository that already has a README, use **Add file → Upload files**.
3. Select the contents of the extracted folder and drag them into the upload area. Include the entire `public` folder. Commit the changes to `main`.
4. Open the repository's **Code** tab. You should see `render.yaml`, `package.json`, `package-lock.json`, `server.js`, `db.js`, `domain.js`, `schema.sql`, `seed.js`, and `public/` on the first screen. If you see just a ZIP or another enclosing folder, move the extracted files to this level before continuing.

[GitHub file upload instructions](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)

## 2. Create the Render services

1. Open the [Render dashboard](https://dashboard.render.com/). Sign in and select **New → Blueprint**.
2. Connect GitHub, grant access to the `island-stock` repository, and click **Connect** next to it. Enter **Island Stock** as the Blueprint name, select `main`, and use the default `render.yaml` path.
3. Enter a password for each account below. Use 8–256 characters. For a publicly shared class site, choose a different password for each role and share the grading credential privately. The website prefills the username when a user chooses a profile.

| Render field | Profile | Username |
| --- | --- | --- |
| `ADMIN_PASSWORD` | Maya Jules · Administrator | `maya.jules` |
| `MANAGER_PASSWORD` | Daren Clarke · Inventory Manager | `daren.clarke` |
| `STAFF_PASSWORD` | Leah Noel · Inventory Staff | `leah.noel` |
| `MANAGEMENT_PASSWORD` | Aaron Pierre · Management | `aaron.pierre` |

4. Review the two resources and their plans. The included configuration requests one Free web service and one Free PostgreSQL database in Virginia. Click **Deploy Blueprint**. Render supplies the database connection and generates the token-signing secret.
5. Open the web service named `island-stock-web` in Render. Once it is **Live**, click its HTTPS `onrender.com` address. This is the address to submit. The database connection URL is a private credential.
6. For a quick health check, append `/health` to the web address. A working application and database return `{"status":"ok"}`. Use the main web address for the sign-in screen.

Render's Free PostgreSQL database expires **30 days after creation**. Check that the grading date falls within this window or arrange longer hosting before expiry. Only one Free PostgreSQL database can be active per workspace. The Free web service can take about a minute to wake after 15 minutes without traffic.

[Render Blueprint setup](https://render.com/docs/infrastructure-as-code) · [Render Free account limits](https://render.com/docs/free)

## 3. Capture evidence that the backend works

1. On a laptop, choose **Leah Noel**, sign in, and open **Stock movements → Receive**.
2. Select **Sunfield Rice 5 kg** and note the current balance. Enter **1** bag with the reference **SUBMISSION-01** and click **Post receipt** once. Record the movement ID and the new balance.
3. On your phone or in a private browser window, open the same Render website. Choose **Aaron Pierre** and sign in. Open **Movement history**, then look for **SUBMISSION-01**. Open that movement and compare the ID, recorded user, and before/after quantities with the first screen. The balance should have increased by exactly one bag.
4. For your submission, capture the receipt in the second session and the Render dashboard showing both services running. Keep passwords, tokens, and database URLs out of screenshots.
5. When another user has made changes, use **Refresh inventory** or navigate to another inventory screen. An open form keeps its original revision. If the app reports a conflict, refresh, review the new balance, and complete the form again.

## What is connected

- The first start creates the tables in `schema.sql` under the `island_stock` schema and loads the project's four accounts, products, suppliers, and opening history. Later starts retain new inventory and history. Entries made previously in the browser-only website require a separate import.
- Express verifies passwords against salted scrypt hashes. A successful sign-in issues a signed, four-hour JWT. The browser keeps its token in memory. Reopening the page requires a new sign-in. Sign-out revokes that session in PostgreSQL.
- Administrators and inventory managers manage products and suppliers, post movements and adjustments, and run reports. Inventory staff can post receipts and issues. Management can read inventory and run reports. Each stock-writing account can manage its own saved receipt draft.
- The API supplies inventory and movement rows. The website builds its low-stock list, history, and printable/CSV reports from those records. Profiles with access to history can see the underlying movement rows.
- Posting a movement locks the inventory revision, validates permissions and stock, writes the new balance and history entry, and commits both together. An identical retry with the original submission key returns the saved movement. Corrections are recorded as new adjustments.
- The database accepts private internal connections from Render. The web application is the public entry point. The included schema was built from the current website's records. If your team has a separately approved SQL schema, compare it with `schema.sql` before combining databases.

### API routes

All routes use the prefix `/api/v1`. Protected routes take an `Authorization: Bearer <token>` header. Mutations take `{"revision":0,"fields":{}}` with the current revision and the relevant form values.

| Method and route | Purpose |
| --- | --- |
| `POST /login` | Takes profileId, username, and password. Returns user and token. |
| `POST /logout` | Revokes the current session. |
| `GET /inventory` | Reads products, suppliers, movement history, the user's draft, and the current revision. |
| `POST /products`, `POST /suppliers` | Creates a record, or updates one when the fields include its ID. |
| `POST /active` | Changes a product or supplier's active status. |
| `POST /receipt-draft` | Saves or discards the signed-in user's draft. |
| `POST /transactions` | Posts a receipt, issue, or adjustment. Requires a UUID in the `Idempotency-Key` header. |

## If deployment stops

| What you see | What to check |
| --- | --- |
| Render cannot find the Blueprint or package | Check the selected branch and the location of `render.yaml` and `package.json` in GitHub. |
| The build runs but startup fails | Open the web service's **Logs**. Verify the database is available, the Blueprint supplies `DATABASE_URL` and `JWT_SECRET`, and all four password fields contain at least eight characters. |
| A sign-in password needs changing | Under the web service's **Environment** settings, change that profile's password field, save the change and redeploy. On startup the app updates the stored hash and revokes that profile's old sessions. |
| You still see changes only on one computer | Open the same Render web service URL on both computers. An older standalone copy of the website still uses its original storage. |

For a local installation, use Node.js 24 and an empty PostgreSQL database. Set the same environment variables listed in `render.yaml`, including your database connection URL and a random signing secret of at least 32 characters. Run `npm ci` and `npm start`, then visit `http://localhost:3000`.

