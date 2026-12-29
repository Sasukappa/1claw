# Workshop Certificates

Participation certificates that anyone can check. You approve each workshop's list once in [1claw](https://1claw.co), and the QR code on every certificate shows whether it's genuine.

<img src="screenshots/new-batch.png" alt="New batch form with the workshop details and names, next to a preview of the certificate">
<p>
  <img src="screenshots/approval.png" width="49%" alt="Waiting for approval, with the list code to compare in 1claw">
  <img src="screenshots/check.png" width="49%" alt="Check page saying a certificate is genuine, with its details">
</p>

The screenshots use sample data.

- [Features](#features)
- [Try the demo](#try-the-demo)
- [Set it up](#set-it-up)
- [Issue certificates](#issue-certificates)
- [Privacy and safety](#privacy-and-safety)
- [How it works](#how-it-works)
- [Limitations](#limitations)
- [Development](#development)
- [Credits](#credits)

## Features

- **One approval per workshop:** paste the names, approve the list in 1claw, and all the certificates are ready.
- **Easy to check:** the QR code opens a page that says if the certificate is genuine, or if it was changed or cancelled. No account needed.
- **Private names:** participants' names aren't sent to 1claw and aren't in the public files.
- **Cancel one certificate** without affecting the others, for example after a typo.
- **Print or PDF:** one A4 page per person, or a link you can send.
- **English and Romanian** certificates and check page.
- **Nothing else to install:** it only needs Node.js and a free GitHub Pages site.

## Try the demo

You need [Node.js](https://nodejs.org/) 22.9 or newer.

```bash
git clone https://github.com/Sasukappa/1claw.git
cd 1claw
npm run demo
```

Open <http://localhost:4100>. The demo runs a pretend 1claw on your computer, so you don't need an account. Its certificates are marked as not real, and it starts empty every time.

## Set it up

1. **Make your own copy.** Fork this repository and clone your fork. If `docs/batches` already has files in it, those certificates belong to someone else. Delete them, along with `docs/issuer.json`, `docs/keys.json` and `docs/cancelled.json`.
2. **Turn on the check page.** On GitHub, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/docs`.
3. **Get a 1claw key.** Create a free account at [1claw.co](https://1claw.co). In its dashboard, open **Agents > New Agent**, keep the default settings, and copy the key at the end. It starts with `ocv_` and is shown only once.
4. **Save the key.** Copy `.env.example` to `.env` and paste the key after `ONECLAW_AGENT_KEY=`.
5. **Start the app** and open <http://localhost:4100>:

   ```bash
   npm start
   ```

6. Enter the name that should be on the certificates. The app suggests the address of your check page.

## Issue certificates

1. Choose **New batch**, fill in the workshop and paste the names, one per line. The preview shows every certificate.
2. Choose **Ask for approval** and open 1claw. If it shows the same list code as the app, approve.
3. Publish the list. The app shows these commands too:

   ```bash
   git add docs
   git commit -m "Publish certificates"
   git push
   ```

4. When the app says the batch is on the check page, print the certificates or download the links and send them.

To cancel a certificate, choose **Cancel** next to the name, then publish again.

**Back up the `data` folder.** It's the only place with the names and links, and Git ignores it. If you lose it, the certificates you've handed out still work, but the app can't show or cancel them any more.

## Privacy and safety

- **1claw doesn't get the names.** It gets the workshop, the date, the organiser, the number of certificates and a fingerprint of the list.
- **The public files don't have the names either.** They contain a fingerprint for each certificate, the workshop details, and the name and role of the person who signs.
- **The name is in the certificate's link,** after the `#`. Browsers don't send that part to the website, but anyone who has the link can read it.
- **The app only works on your computer.** It listens on `localhost`, refuses requests from other websites, and has no analytics or trackers.
- **The 1claw key can't approve a list.** Only a person can. Still, use an agent made just for this app, and don't give it access to your vaults.

## How it works

1. Every certificate gets a random salt. Its fingerprint is the SHA-256 hash of the name and the salt, so nobody can find a name by guessing.
2. The app writes down the workshop details and all the fingerprints, then asks 1claw to approve the hash of that text.
3. When you approve, 1claw signs a [receipt](https://docs.1claw.co/docs/treasury/approval-receipts) that contains your decision and the hash. The app checks it and saves both in `docs/batches`.
4. The check page reads the name and the salt from the link and does the rest in the visitor's browser:

| Check | If it fails |
|---|---|
| The receipt was signed with one of 1claw's published keys | Not genuine |
| It approves exactly this text, from the organiser's 1claw account | Not genuine |
| The name and the salt match a fingerprint in the text | Not genuine |
| The fingerprint isn't on the cancelled list | Cancelled |

All of this is in [`proof.js`](docs/lib/proof.js). The site also keeps a copy of 1claw's keys, so old certificates can be checked even if 1claw is offline.

## Limitations

- **The address matters.** Anyone can copy the check page and publish their own certificates on another site. The page reminds visitors to look at the address.
- **Whoever can push to the repository can change the check page.** Protect your GitHub account with two-factor authentication.
- **Paper can be edited.** Someone could print a different name next to a genuine QR code, so compare the paper with the details on the check page.
- **It proves the organiser approved the name.** It doesn't prove who is holding the certificate.
- **Old browsers can't check signatures.** It needs Chrome or Edge 137, Firefox 129 or Safari 17, or newer. Older ones say they can't check.
- **1claw's free plan has 100 API calls a month.** A batch uses about 4 to 11, depending on how quickly you approve it.
- **It hasn't been used with a real approval yet.** So far it's tested with the pretend 1claw and with the receipt checker from 1claw's own SDK.

## Development

There are no packages to install. Run the tests with:

```bash
npm test
```

| Folder | Contents |
|---|---|
| [`app`](app) | The organiser's pages |
| [`src`](src) | The local server, the 1claw client and the pretend 1claw |
| [`docs`](docs) | The check page and the published lists |
| [`test`](test) | Tests |

If port 4100 is taken, set another one with `PORT=4200 npm start`.

## Credits

- [uqr](https://github.com/unjs/uqr) makes the QR codes.
- [Archivo](https://github.com/Omnibus-Type/Archivo) is the font.

Their licenses are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

This is an independent project. It isn't made or endorsed by 1claw.

## License

[MIT](LICENSE)
