# Cloudinary setup

Product photos live on Cloudinary. The database only keeps their addresses.

## 1. Create the account

1. Create a free account on cloudinary.com.
2. In the dashboard, open **Settings, then API Keys** (or the "Product environment credentials" box). Note the **cloud name**, the **API key** and the **API secret**.

## 2. Give the values to the API

Set them as environment variables on Render (Environment tab) and in your local `.env` (which is git-ignored). Never put them in the repository, in an issue or in a chat.

| Variable | Value | Secret? |
| --- | --- | --- |
| `CLOUDINARY_CLOUD_NAME` | the cloud name | no, but required in production |
| `CLOUDINARY_API_KEY` | the API key | yes |
| `CLOUDINARY_API_SECRET` | the API secret | yes |
| `IMAGE_HOSTS` | optional: other hosts allowed for photos | no |

The API refuses to start in production without `CLOUDINARY_CLOUD_NAME`. Without the key and secret it starts, but `POST /api/v1/uploads/signature` answers that uploads are not configured.

## 3. How an upload works

1. The dashboard calls `POST /api/v1/uploads/signature` (needs `catalog:edit`). The answer holds `uploadUrl`, `apiKey`, `timestamp`, `folder`, `allowedFormats` and `signature`.
2. The dashboard sends the file to `uploadUrl` as `multipart/form-data` with the fields `file`, `api_key`, `timestamp`, `folder`, `allowed_formats` and `signature`, exactly as received.
3. Cloudinary answers with `secure_url`. That address is what the dashboard sends to the API in the product's `images`.

A signature only works for our folder, for jpg, jpeg, png and webp, and for a short time.

## 4. Showing photos on the storefront

Add transformations to the address instead of loading the original, for example replace `/image/upload/` with `/image/upload/w_600,q_auto,f_auto/`. Pages stay light on mobile data.
