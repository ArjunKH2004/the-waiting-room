# Announcement voiceovers

There are 30 announcement lines. Record each one and save it as the file name shown, in
`client/public/announcements/`. Any line without a file falls back to ElevenLabs (if `ELEVENLABS_API_KEY` is set)
or the browser's built-in voice.

Tips: MP3, mono is fine, about -3 dB peak, no leading silence (the chime plays first). Rebuild and redeploy after
adding files (`npm run cf:deploy`).

| File | Line |
| --- | --- |
| `01.mp3` | Boarding for A New Beginning has not yet been called. Please remain in the waiting area. |
| `02.mp3` | Boarding for A Place Called Tomorrow has not yet been called. Please remain in the waiting area. |
| `03.mp3` | Boarding for Somewhere Quieter has not yet been called. Please remain in the waiting area. |
| `04.mp3` | Boarding for The Next Chapter has not yet been called. Please remain in the waiting area. |
| `05.mp3` | Boarding for The Original Plan has not yet been called. Please remain in the waiting area. |
| `06.mp3` | Flight WR 104 to Somewhere Unknown has not yet been assigned a gate. Further information will be displayed when it is available. |
| `07.mp3` | Flight WR 217 to Somewhere Unknown has not yet been assigned a gate. Further information will be displayed when it is available. |
| `08.mp3` | Flight WR 330 to Somewhere Unknown has not yet been assigned a gate. Further information will be displayed when it is available. |
| `09.mp3` | Flight WR 509 to Somewhere Unknown has not yet been assigned a gate. Further information will be displayed when it is available. |
| `10.mp3` | Good afternoon. Please keep your belongings with you at all times. |
| `11.mp3` | Good afternoon. Thank you for waiting. |
| `12.mp3` | Good evening. Please keep your belongings with you at all times. |
| `13.mp3` | Good evening. Thank you for waiting. |
| `14.mp3` | Good morning. Please keep your belongings with you at all times. |
| `15.mp3` | Good morning. Thank you for waiting. |
| `16.mp3` | If you are waiting to be met, please continue to wait in the lounge. |
| `17.mp3` | Lost property is held at the information desk. It will be kept for as long as it takes. |
| `18.mp3` | Passengers are reminded that the clocks in this terminal are correct. |
| `19.mp3` | Passengers travelling to A New Beginning: there is no change to your departure at this time. |
| `20.mp3` | Passengers travelling to A Place Called Tomorrow: there is no change to your departure at this time. |
| `21.mp3` | Passengers travelling to Somewhere Quieter: there is no change to your departure at this time. |
| `22.mp3` | Passengers travelling to The Next Chapter: there is no change to your departure at this time. |
| `23.mp3` | Passengers travelling to The Original Plan: there is no change to your departure at this time. |
| `24.mp3` | Please do not leave baggage unattended. |
| `25.mp3` | Some departures from this lounge do not appear on the board. |
| `26.mp3` | The coffee corner is open. |
| `27.mp3` | The service to The Life I Imagined is now expected to depart later than planned. |
| `28.mp3` | This is a general announcement. There is no further information at this time. |
| `29.mp3` | We apologise for the delay to the service to Home. We do not yet have a revised time. |
| `30.mp3` | Would the passenger who has been waiting the longest please make themselves comfortable. |
