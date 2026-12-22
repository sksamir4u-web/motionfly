# MotionFly AI — Firestore Security Spec

## Access Matrix
| Collection | Get | List | Create | Update | Delete |
| --- | --- | --- | --- | --- | --- |
| `/test/connection` | public | deny | deny | deny | deny |
| `/admins/{uid}` | self or admin | admin | admin | admin | admin |
| `/users/{userId}` | owner (verified) or admin | admin | owner (`role:'user'`, `planId:'free'`, `creditsRemaining:1`, `freeVideoUsed:false`, `totalVideosCreated:0`) | admin OR owner (display fields only, OR consume 1 credit) | admin |
| `/videos/{videoId}` | owner (verified) or admin | admin OR `ownerId == uid` | verified owner (`id == videoId`) | admin OR owner (`title`, `updatedAt`) | owner or admin |
| `/plans/{planId}` | public | public | admin | admin | admin |
| `/subscriptions/{subId}` | owner (verified) or admin | admin OR `userId == uid` | verified owner (`status:'pending'`, price/credits match active plan) | admin (`status`, `paymentNote`, `updatedAt`) | admin |
| `/samples/{sampleId}` | public | public | admin | admin | admin |
| `/contactMessages/{msgId}` | admin | admin | public (schema validated) | deny | admin |

## Key Invariants
- Global default-deny rule at `/databases/{database}/documents/{document=**}`.
- Admin bootstrap email `motionflyai@gmail.com` requires `email_verified == true`.
- Users cannot mint credits, change their role, reset `freeVideoUsed`, or spoof subscription `priceInr` / `creditsGranted`.
- Subscription activation and credit grants are performed exclusively by admins in a Firestore `writeBatch`.
- Deleting a video record does not reset `freeVideoUsed` or restore credits.
- Cloudinary upload signing (`POST /api/cloudinary/sign`) verifies a Google Firebase RS256 ID token for the admin account server-side; `CLOUDINARY_API_SECRET` never leaves the server.
- All user-generated text is rendered through React escaping (no `dangerouslySetInnerHTML`).
