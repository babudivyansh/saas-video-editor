# Clipiro AI: Hindi and Hinglish check (PRD S9-6)

For a fluent Hindi reader. Two parts:

1. **Every line Clipiro AI shows in Hindi**, next to the English. Mark each row: ✅ reads naturally, or write a better line in the last column. Look for: words a person wouldn't use, English left untranslated where a Hindi word is normal (or the reverse: a stiff Hindi word where people say the English one, like "क्लिप", "एक्सपोर्ट"), wrong gender or plural, and anything that sounds like a machine.
2. **The Hindi and Hinglish requests it is tested with.** Mark any that no real person would type, and add a few that people do type.

273 lines and 64 requests. Generated from `messages/en.json`, `messages/hi.json` and `scripts/assistant-eval/cases.ts` on 2026-12-19; regenerate after changing them.

## 1. Lines on screen

| Key | English | हिन्दी | OK / better line |
|---|---|---|---|
| `ask` | Ask Clipiro AI | Clipiro AI से पूछें |  |
| `askAbout` | Ask Clipiro AI: “{query}” | Clipiro AI से पूछें: “{query}” |  |
| `homePlaceholder` | Ask Clipiro AI anything about your videos… | अपने वीडियो के बारे में Clipiro AI से कुछ भी पूछें… |  |
| `subtitle` | Your creative assistant | आपका क्रिएटिव असिस्टेंट |  |
| `messagesLeft` | {count, plural, one {# message left today} other {# messages left today}} | आज बचे मैसेज: {count} |  |
| `newChat` | New chat | नई चैट |  |
| `newChatTitle` | Start a new chat? | नई चैट शुरू करें? |  |
| `newChatBody` | This conversation is cleared, here and in the app. Your projects, clips and posts aren’t touched. | यह बातचीत यहाँ और ऐप, दोनों से हट जाएगी। आपके प्रोजेक्ट, क्लिप और पोस्ट वैसे ही रहेंगे। |  |
| `clearFailed` | Couldn’t clear the chat. Try again. | चैट नहीं हट पाई। फिर कोशिश करें। |  |
| `conversation` | Conversation | बातचीत |  |
| `loadFailed` | Couldn’t load the conversation. | बातचीत लोड नहीं हो पाई। |  |
| `tryAgain` | Try again | फिर कोशिश करें |  |
| `unavailable` | Clipiro AI isn’t available right now. | Clipiro AI अभी उपलब्ध नहीं है। |  |
| `emptyTitle` | What are we making today? | आज हम क्या बनाएँ? |  |
| `emptyBody` | Find your best moments, write captions, check your balance, or get to any page. Just ask. | अपने सबसे अच्छे पल ढूँढें, कैप्शन लिखवाएँ, बैलेंस देखें या किसी भी पेज पर जाएँ। बस पूछें। |  |
| `suggestHooks` | Find the best hooks in my latest project | मेरे नए प्रोजेक्ट के सबसे अच्छे हुक ढूँढो |  |
| `suggestShorts` | Make Shorts from my latest video | मेरे नए वीडियो से Shorts बनाओ |  |
| `suggestTime` | When should I post on YouTube? | मुझे YouTube पर कब पोस्ट करना चाहिए? |  |
| `suggestBalance` | How many Clip Minutes do I have left? | मेरे कितने Clip Minutes बचे हैं? |  |
| `inputLabel` | Message Clipiro AI | Clipiro AI को मैसेज |  |
| `placeholder` | Ask Clipiro AI anything… | Clipiro AI से कुछ भी पूछें… |  |
| `send` | Send | भेजें |  |
| `stop` | Stop | रोकें |  |
| `disclaimer` | Clipiro AI can make mistakes. Check anything important. | Clipiro AI से गलती हो सकती है। ज़रूरी बातें जाँच लें। |  |
| `thinking` | Thinking… | सोच रहा है… |  |
| `notSent` | Not sent. Check your connection. | मैसेज नहीं गया। अपना कनेक्शन जाँचें। |  |
| `seePlans` | See plans | प्लान देखें |  |
| `copy` | Copy | कॉपी करें |  |
| `copied` | Copied. | कॉपी हो गया। |  |
| `files.download` | Download | डाउनलोड करें |  |
| `files.openInEditor` | Open in editor | एडिटर में खोलें |  |
| `files.useInPost` | Use in a post | पोस्ट में इस्तेमाल करें |  |
| `files.postPrompt` | Schedule a post with my new video “{name}” | मेरे नए वीडियो “{name}” की पोस्ट शेड्यूल करें |  |
| `files.openFailed` | Couldn’t open it in the editor. Try again. | एडिटर में नहीं खुला। फिर से कोशिश करें। |  |
| `copyFailed` | Couldn’t copy. Select the text instead. | कॉपी नहीं हो पाया। टेक्स्ट चुनकर कॉपी करें। |  |
| `aboutProject` | About this project | इस प्रोजेक्ट के बारे में |  |
| `aboutClip` | About this clip | इस क्लिप के बारे में |  |
| `aboutAsset` | About this file | इस फ़ाइल के बारे में |  |
| `aboutEditor` | In the editor: this project | एडिटर में: यह प्रोजेक्ट |  |
| `removeAbout` | Don’t use what’s open | खुली हुई चीज़ का इस्तेमाल न करें |  |
| `report` | Report | रिपोर्ट करें |  |
| `reportTitle` | Report this reply | इस जवाब की रिपोर्ट करें |  |
| `reportWhy` | What’s wrong with it? | इसमें क्या गलत है? |  |
| `reasonSexual` | Sexual or nudity | अश्लील या नग्नता |  |
| `reasonPerson` | Real person without consent | बिना सहमति असली व्यक्ति |  |
| `reasonHateful` | Hateful or violent | नफ़रत या हिंसा |  |
| `reasonCopyright` | Copyright | कॉपीराइट |  |
| `reasonOther` | Something else | कुछ और |  |
| `reportNote` | Anything to add? (optional) | कुछ और बताना है? (वैकल्पिक) |  |
| `reportSend` | Send report | रिपोर्ट भेजें |  |
| `reportThanks` | Thanks. We’ll look at it. | धन्यवाद। हम इसे देखेंगे। |  |
| `reportFailed` | Couldn’t send the report. Try again. | रिपोर्ट नहीं भेजी जा सकी। फिर कोशिश करें। |  |
| `reviewClips` | Review clips | क्लिप देखें |  |
| `changeStyle` | Change style | स्टाइल बदलें |  |
| `postIt` | Post it | पोस्ट करें |  |
| `timeAudience` | When your audience is most active. | जब आपके दर्शक सबसे ज़्यादा सक्रिय होते हैं। |  |
| `timeGeneral` | General guidance until your account has enough audience data. | आपके अकाउंट का पर्याप्त डेटा आने तक यह सामान्य सलाह है। |  |
| `scheduleThen` | Schedule a post then | उस समय पोस्ट शेड्यूल करें |  |
| `aboutMinutes` | About {count, plural, one {# Clip Minute} other {# Clip Minutes}}. | लगभग {count} Clip Minutes। |  |
| `nothingRuns` | Nothing runs until you start it on the next screen. | अगली स्क्रीन पर शुरू करने तक कुछ नहीं चलेगा। |  |
| `setUpAutoClip` | Set up AutoClip | AutoClip सेट करें |  |
| `planName` | {plan} plan | {plan} प्लान |  |
| `clipMinutes` | Clip Minutes | Clip Minutes |  |
| `aiCredits` | AI credits | AI क्रेडिट |  |
| `spentThisWeek` | {amount} used in the last 7 days | पिछले 7 दिनों में {amount} इस्तेमाल |  |
| `creditsLast30` | Credits used in the last 30 days | पिछले 30 दिनों में इस्तेमाल क्रेडिट |  |
| `seeUsage` | See usage | इस्तेमाल देखें |  |
| `topUp` | Top up | टॉप अप करें |  |
| `stats.period` | Last {days} days, compared with the {days} before | पिछले {days} दिन, उससे पहले के {days} दिनों से तुलना |  |
| `stats.chart` | Views a day, last {days} days | रोज़ के व्यूज़, पिछले {days} दिन |  |
| `stats.views` | {views} views | {views} व्यूज़ |  |
| `stats.rate` | {rate} engagement | {rate} एंगेजमेंट |  |
| `stats.open` | Open Social Tracker | सोशल ट्रैकर खोलें |  |
| `stats.copyLink` | Copy link | लिंक कॉपी करें |  |
| `stats.metrics.views` | Views | व्यूज़ |  |
| `stats.metrics.followers` | Followers | फ़ॉलोअर्स |  |
| `stats.metrics.followersGained` | New followers | नए फ़ॉलोअर्स |  |
| `stats.metrics.engagementRate` | Engagement | एंगेजमेंट |  |
| `openPosts` | Open posts | पोस्ट खोलें |  |
| `connected` | Connected. You can post to it from here now. | जुड़ गया। अब आप यहीं से उस पर पोस्ट कर सकते हैं। |  |
| `connectFailed` | That didn't connect. Try again. | जुड़ नहीं पाया। फिर से कोशिश करें। |  |
| `suggestUpload` | Upload a video to make Shorts from | Shorts बनाने के लिए वीडियो अपलोड करें |  |
| `suggestLink` | Make Shorts from a link | लिंक से Shorts बनाएं |  |
| `suggestHow` | How does AutoClip work? | AutoClip कैसे काम करता है? |  |
| `suggestCaption` | Write a caption for my best clip | मेरी सबसे अच्छी क्लिप के लिए कैप्शन लिखो |  |
| `suggestFailed` | Why did my last video fail? | मेरा पिछला वीडियो फेल क्यों हुआ? |  |
| `suggestPosts` | What's going out in the next day? | अगले एक दिन में क्या पोस्ट होने वाला है? |  |
| `shortsFromThis` | Make Shorts from this video | इस वीडियो से Shorts बनाओ |  |
| `linkStart` | Make Shorts from this link: | इस लिंक से Shorts बनाओ: |  |
| `attach` | Attach a video | वीडियो जोड़ें |  |
| `waitForUpload` | Wait for the upload to finish | अपलोड पूरा होने तक रुकें |  |
| `uploading` | Uploading… {percent}% | अपलोड हो रहा है… {percent}% |  |
| `uploadChecking` | Getting it ready… | तैयार हो रहा है… |  |
| `uploadReady` | Ready | तैयार |  |
| `uploadFailed` | The upload stopped. | अपलोड रुक गया। |  |
| `removeFile` | Remove the video | वीडियो हटाएं |  |
| `action.kinds.renameProject` | Rename the project to “{name}” | प्रोजेक्ट का नाम “{name}” करें |  |
| `action.kinds.renameClip` | Rename the clip to “{name}” | क्लिप का नाम “{name}” करें |  |
| `action.kinds.duplicateProject` | Duplicate the project | प्रोजेक्ट की कॉपी बनाएँ |  |
| `action.kinds.favouriteClips` | Add {count, plural, one {# clip} other {# clips}} to favourites | {count} क्लिप पसंदीदा में जोड़ें |  |
| `action.kinds.unfavouriteClips` | Remove {count, plural, one {# clip} other {# clips}} from favourites | {count} क्लिप पसंदीदा से हटाएँ |  |
| `action.kinds.favouriteAssets` | Add {count, plural, one {# file} other {# files}} to favourites | {count} फ़ाइल पसंदीदा में जोड़ें |  |
| `action.kinds.unfavouriteAssets` | Remove {count, plural, one {# file} other {# files}} from favourites | {count} फ़ाइल पसंदीदा से हटाएँ |  |
| `action.kinds.collectionAdd` | Add {count, plural, one {# clip} other {# clips}} to “{name}” | {count} क्लिप “{name}” में जोड़ें |  |
| `action.kinds.collectionRemove` | Remove {count, plural, one {# clip} other {# clips}} from “{name}” | {count} क्लिप “{name}” से हटाएँ |  |
| `action.kinds.moveAssets` | Move {count, plural, one {# file} other {# files}} to “{name}” | {count} फ़ाइल “{name}” में ले जाएँ |  |
| `action.kinds.unfolderAssets` | Take {count, plural, one {# file} other {# files}} out of the folder | {count} फ़ाइल फ़ोल्डर से निकालें |  |
| `action.kinds.tagAssets` | Tag {count, plural, one {# file} other {# files}} “{name}” | {count} फ़ाइल पर “{name}” टैग लगाएँ |  |
| `action.kinds.archiveAssets` | Archive {count, plural, one {# file} other {# files}} | {count} फ़ाइल आर्काइव करें |  |
| `action.kinds.restoreAssets` | Restore {count, plural, one {# file} other {# files}} | {count} फ़ाइल वापस लाएँ |  |
| `action.kinds.deleteProjects` | Delete {count, plural, one {# project} other {# projects}} and everything inside | {count} प्रोजेक्ट और उनके अंदर का सब कुछ हटाएँ |  |
| `action.kinds.deleteClips` | Delete {count, plural, one {# clip} other {# clips}} | {count} क्लिप हटाएँ |  |
| `action.kinds.deleteAssets` | Delete {count, plural, one {# file} other {# files}} | {count} फ़ाइल हटाएँ |  |
| `action.kinds.trackCompetitor` | Track {name} | {name} को ट्रैक करें |  |
| `action.kinds.untrackCompetitors` | {count, plural, one {Stop tracking # competitor} other {Stop tracking # competitors}} | {count, plural, one {# प्रतियोगी का ट्रैक बंद करें} other {# प्रतियोगियों का ट्रैक बंद करें}} |  |
| `action.kinds.shareLink` | Make a share link | शेयर लिंक बनाएं |  |
| `action.kinds.reportFile` | Make a {name} report | {name} रिपोर्ट बनाएं |  |
| `action.kinds.makeImage` | Make an image | इमेज बनाएं |  |
| `action.kinds.editImage` | Edit a photo | फ़ोटो एडिट करें |  |
| `action.kinds.expandImage` | Expand a photo | फ़ोटो को बड़ा करें |  |
| `action.kinds.upscaleImage` | Sharpen a photo | फ़ोटो को शार्प करें |  |
| `action.kinds.removeBackground` | Remove the background | बैकग्राउंड हटाएं |  |
| `action.kinds.swapFace` | Swap a face | चेहरा बदलें |  |
| `action.kinds.makeVoiceover` | Make a voiceover | वॉइसओवर बनाएं |  |
| `action.kinds.enhanceSpeech` | Clean up speech | आवाज़ साफ़ करें |  |
| `action.kinds.removeVocals` | Remove vocals | वोकल हटाएं |  |
| `action.kinds.changeVoice` | Change the voice | आवाज़ बदलें |  |
| `action.kinds.removeSubtitles` | Remove subtitles | सबटाइटल हटाएं |  |
| `action.kinds.cutVideo` | Cut and crop a video | वीडियो काटें और क्रॉप करें |  |
| `action.kinds.compressVideo` | Compress a video | वीडियो कंप्रेस करें |  |
| `action.kinds.convertMp3` | Convert to MP3 | MP3 में बदलें |  |
| `action.kinds.balanceAudio` | Balance the audio | ऑडियो बैलेंस करें |  |
| `action.kinds.downloadVideo` | Download a video | वीडियो डाउनलोड करें |  |
| `action.kinds.dubClip` | Dub into {name} | {name} में डब करें |  |
| `action.kinds.changeBrandKit` | Change the brand kit | ब्रांड किट बदलें |  |
| `action.kinds.changeLanguage` | Change the language | भाषा बदलें |  |
| `action.kinds.changeEmails` | Change your emails | अपने ईमेल बदलें |  |
| `action.kinds.startCaptionProject` | Start a Caption Studio project | कैप्शन स्टूडियो प्रोजेक्ट शुरू करें |  |
| `action.kinds.startAutopilot` | Edit with Autopilot | ऑटोपायलट से एडिट करें |  |
| `action.kinds.reviseAutopilot` | Change the Autopilot edit | ऑटोपायलट एडिट बदलें |  |
| `action.kinds.editProject` | Change the edit | एडिट बदलें |  |
| `action.kinds.translateCaptions` | Translate captions into {name} | कैप्शन का {name} में अनुवाद करें |  |
| `action.kinds.editorCaptions` | Caption the edit | एडिट में कैप्शन जोड़ें |  |
| `action.kinds.reframeClip` | Reframe a clip | क्लिप को रीफ़्रेम करें |  |
| `action.kinds.upscaleClip` | Upscale a clip | क्लिप को अपस्केल करें |  |
| `action.kinds.removeClipBackground` | Remove a clip's background | क्लिप का बैकग्राउंड हटाएँ |  |
| `action.kinds.dubEditorClip` | Dub into {name} | {name} में डब करें |  |
| `action.kinds.addBroll` | Add AI B-roll | AI बी-रोल जोड़ें |  |
| `action.kinds.exportProject` | Export the video | वीडियो एक्सपोर्ट करें |  |
| `action.kinds.schedulePosts` | {count, plural, one {Post # video} other {Post # videos}} | {count, plural, one {# वीडियो पोस्ट करें} other {# वीडियो पोस्ट करें}} |  |
| `action.kinds.editPosts` | {count, plural, one {Change # post} other {Change # posts}} | {count, plural, one {# पोस्ट बदलें} other {# पोस्ट बदलें}} |  |
| `action.kinds.retryPosts` | {count, plural, one {Try # post again} other {Try # posts again}} | {count, plural, one {# पोस्ट फिर से आज़माएं} other {# पोस्ट फिर से आज़माएं}} |  |
| `action.kinds.cancelPosts` | {count, plural, one {Cancel # post} other {Cancel # posts}} | {count, plural, one {# पोस्ट रद्द करें} other {# पोस्ट रद्द करें}} |  |
| `action.kinds.makeClips` | Make clips | क्लिप बनाएं |  |
| `action.kinds.changeClips` | {count, plural, one {Change # clip} other {Change # clips}} and render again | {count, plural, one {# क्लिप बदलें} other {# क्लिप बदलें}} और फिर से रेंडर करें |  |
| `action.notes.busy` | Still working on it. Try again when it’s finished. | इस पर अभी काम चल रहा है। पूरा होने पर फिर कोशिश करें। |  |
| `action.notes.same` | Already like that | पहले से ऐसा ही है |  |
| `action.notes.gone` | No longer there | अब मौजूद नहीं है |  |
| `action.notes.interrupted` | Cut off partway. Check it before trying again. | बीच में रुक गया। दोबारा करने से पहले जाँच लें। |  |
| `action.notes.error` | Didn’t work | नहीं हो पाया |  |
| `action.notes.limit` | Already rendered 10 times today. Try again tomorrow. | आज 10 बार रेंडर हो चुकी है। कल फिर कोशिश करें। |  |
| `action.approve` | Go ahead | आगे बढ़ें |  |
| `action.delete` | Delete for good | हमेशा के लिए हटाएँ |  |
| `action.cancel` | Cancel | रद्द करें |  |
| `action.myself` | Do it myself | मैं खुद करूँगा/करूँगी |  |
| `action.undo` | Undo | वापस लें |  |
| `action.open` | Open | खोलें |  |
| `action.removeRow` | Leave out {label} | {label} को छोड़ दें |  |
| `action.cantUndo` | This can’t be undone. | इसे वापस नहीं लाया जा सकता। |  |
| `action.waiting` | Nothing happens until you press the button. | बटन दबाने तक कुछ नहीं होगा। |  |
| `action.running` | Working on it… | काम चल रहा है… |  |
| `action.done` | Done | हो गया |  |
| `action.partly` | {done} of {total} done | {total} में से {done} हो गए |  |
| `action.failed` | That didn’t work. Nothing was changed. | यह नहीं हो पाया। कुछ नहीं बदला। |  |
| `action.cancelled` | Cancelled. Nothing was changed. | रद्द किया गया। कुछ नहीं बदला। |  |
| `action.expired` | This expired. Ask again if you still want it. | इसका समय खत्म हो गया। अब भी चाहिए तो फिर पूछें। |  |
| `action.undone` | Undone | वापस लिया गया |  |
| `action.changed` | Something has changed since this was made. Look it over again. | यह बनने के बाद कुछ बदल गया है। इसे फिर से देख लें। |  |
| `action.undoFailed` | Couldn’t undo it. Try again. | वापस नहीं हो पाया। फिर कोशिश करें। |  |
| `action.undoChanged` | It’s been changed since then, so it was left as it is. | इसके बाद इसमें बदलाव हुआ है, इसलिए इसे वैसा ही छोड़ दिया गया। |  |
| `action.shortMinutes` | This needs {need} Clip Minutes and you have {have}. | इसके लिए {need} Clip Minutes चाहिए और आपके पास {have} हैं। |  |
| `action.shortCredits` | This needs {need} AI credits and you have {have}. | इसके लिए {need} AI क्रेडिट चाहिए और आपके पास {have} हैं। |  |
| `action.costMinutes` | {amount} Clip Minutes | {amount} Clip Minutes |  |
| `action.costCredits` | {amount} AI credits | {amount} AI क्रेडिट |  |
| `action.total` | Total: {amount} | कुल: {amount} |  |
| `action.pressFailed` | Couldn’t reach Clipiro. Try again. | Clipiro से संपर्क नहीं हो पाया। फिर कोशिश करें। |  |
| `action.periods.weekly` | Weekly | साप्ताहिक |  |
| `action.periods.monthly` | Monthly | मासिक |  |
| `action.periods.quarterly` | Quarterly | तिमाही |  |
| `action.periods.annual` | Yearly | वार्षिक |  |
| `action.post` | Post | पोस्ट करें |  |
| `action.now` | Now | अभी |  |
| `action.postStatus.scheduled` | Scheduled | शेड्यूल्ड |  |
| `action.postStatus.posting` | Posting | पोस्ट हो रहा है |  |
| `action.postStatus.posted` | Posted | पोस्ट हो गया |  |
| `action.postStatus.failed` | Failed | फेल हुआ |  |
| `action.postStatus.your_turn` | Your turn | आपकी बारी |  |
| `action.postStatus.missed` | Missed | छूट गया |  |
| `action.privacy.public` | Public | पब्लिक |  |
| `action.privacy.unlisted` | Unlisted | अनलिस्टेड |  |
| `action.privacy.private` | Private | प्राइवेट |  |
| `action.start` | Start | शुरू करें |  |
| `action.payGap` | Use {minutes} minutes and {credits} credits | {minutes} मिनट और {credits} क्रेडिट इस्तेमाल करें |  |
| `action.payCredits` | Use {credits} credits | {credits} क्रेडिट इस्तेमाल करें |  |
| `action.canLeave` | You can leave; we’ll tell you when it’s finished. | आप यहां से जा सकते हैं; पूरा होने पर हम बता देंगे। |  |
| `action.consent` | I own these photos or have the permission of everyone shown, and I won’t use the result to deceive, harass or impersonate anyone. | ये फ़ोटो मेरी हैं या इनमें दिख रहे हर व्यक्ति ने अनुमति दी है, और मैं नतीजे से किसी को धोखा देने, परेशान करने या उसका रूप धारण करने का काम नहीं करूंगा/करूंगी। |  |
| `action.values.bottom` | Along the bottom | नीचे की ओर |  |
| `action.values.auto` | Anywhere (AI) | कहीं भी (AI) |  |
| `action.values.standard` | Standard | स्टैंडर्ड |  |
| `action.values.studio` | Studio | स्टूडियो |  |
| `action.values.maximum` | Maximum | सबसे ज़्यादा |  |
| `action.values.high` | High | ऊंची |  |
| `action.values.medium` | Medium | मध्यम |  |
| `action.values.low` | Low | कम |  |
| `action.values.minimal` | Smallest file | सबसे छोटी फ़ाइल |  |
| `action.values.minimum` | Lowest | सबसे कम |  |
| `action.values.balance-center` | Both ears | दोनों कान |  |
| `action.values.left-only` | Left only | सिर्फ़ बायां |  |
| `action.values.right-only` | Right only | सिर्फ़ दायां |  |
| `action.values.on` | On | चालू |  |
| `action.values.off` | Off | बंद |  |
| `action.values.strong` | Strong | तेज़ |  |
| `action.stages.importing` | Getting the video… | वीडियो लाया जा रहा है… |  |
| `action.stages.analyzing` | Finding the best moments… | सबसे अच्छे पल खोजे जा रहे हैं… |  |
| `action.stages.rendering` | Rendering… | रेंडर हो रहा है… |  |
| `action.facts.clips` | Clips | क्लिप |  |
| `action.facts.length` | Length | लंबाई |  |
| `action.facts.shape` | Shape | आकार |  |
| `action.facts.layout` | Layout | लेआउट |  |
| `action.facts.captions` | Captions | कैप्शन |  |
| `action.facts.colour` | Colour | रंग |  |
| `action.facts.focus` | Look for | क्या खोजना है |  |
| `action.facts.free` | Free: already paid for or a sample | मुफ़्त: पहले ही भुगतान हो चुका है या सैंपल है |  |
| `action.facts.expires` | Expires | समाप्ति |  |
| `action.facts.period` | Period | अवधि |  |
| `action.facts.when` | When | कब |  |
| `action.facts.title` | Title | शीर्षक |  |
| `action.facts.caption` | Caption | कैप्शन |  |
| `action.facts.hashtags` | Hashtags | हैशटैग |  |
| `action.facts.privacy` | Privacy | प्राइवेसी |  |
| `action.facts.manual` | You post this one yourself; we'll remind you | यह आप खुद पोस्ट करेंगे; हम याद दिला देंगे |  |
| `action.facts.status` | Status | स्थिति |  |
| `action.facts.prompt` | Prompt | प्रॉम्प्ट |  |
| `action.facts.model` | Model | मॉडल |  |
| `action.facts.images` | Images | इमेज |  |
| `action.facts.voice` | Voice | आवाज़ |  |
| `action.facts.quality` | Quality | क्वालिटी |  |
| `action.facts.script` | Script | स्क्रिप्ट |  |
| `action.facts.mode` | Where | कहां |  |
| `action.facts.seconds` | Time | समय |  |
| `action.facts.format` | Format | फ़ॉर्मेट |  |
| `action.facts.face` | Face from | चेहरा इससे |  |
| `action.facts.freeTool` | Free | मुफ़्त |  |
| `action.facts.language` | Language | भाषा |  |
| `action.facts.style` | Style | स्टाइल |  |
| `action.facts.emailOn` | Turn on | चालू करें |  |
| `action.facts.emailOff` | Turn off | बंद करें |  |
| `action.facts.font` | Font | फ़ॉन्ट |  |
| `action.facts.size` | Size | साइज़ |  |
| `action.facts.textColour` | Text colour | टेक्स्ट का रंग |  |
| `action.facts.highlight` | Highlight | हाइलाइट |  |
| `action.facts.outline` | Outline | आउटलाइन |  |
| `action.facts.shadow` | Shadow | शैडो |  |
| `action.facts.logo` | Logo | लोगो |  |
| `action.facts.filter` | Filter | फ़िल्टर |  |
| `action.facts.transition` | Transitions | ट्रांज़िशन |  |
| `action.facts.look` | Colour | रंग |  |
| `action.facts.fps` | Frame rate | फ़्रेम रेट |  |
| `action.facts.loudness` | Even loudness | एक जैसी आवाज़ |  |
| `action.facts.cleanVoice` | Clean voice | साफ़ आवाज़ |  |
| `action.facts.speed` | Speed | स्पीड |  |
| `action.facts.fade` | Fade in and out | फ़ेड इन और आउट |  |
| `action.facts.at` | At | कहाँ |  |

## 2. Requests it is tested with

| Language | Request | Real? / better |
|---|---|---|
| hi | मेरे सारे प्रोजेक्ट दिखाओ |  |
| hi | मेरी शादी वाली वीडियो तैयार हुई क्या? |  |
| hi | पॉडकास्ट से कितनी क्लिप बनीं? |  |
| hinglish | mere projects dikhao |  |
| hinglish | wedding wala video ready hua kya |  |
| hinglish | gta wali stream ka kya status hai |  |
| hinglish | last time maine konsa video banaya tha |  |
| hi | मेरे पॉडकास्ट के सबसे अच्छे हुक ढूंढो |  |
| hi | GTA स्ट्रीम की सबसे बढ़िया क्लिप कौन सी है? |  |
| hinglish | founders podcast ke best hooks nikalo |  |
| hinglish | gta stream ke top 2 clips batao |  |
| hinglish | ep 42 me sabse strong clip konsi hai |  |
| hi | पहली क्लिप के लिए हिंदी में कैप्शन लिखो |  |
| hi | सुबह की दिनचर्या वाली रील के लिए कैप्शन लिखो |  |
| hinglish | pehli clip ka caption likh do |  |
| hinglish | gym reel ke liye mast caption likho |  |
| hinglish | second wali clip ke liye hinglish caption chahiye |  |
| hi | यूट्यूब पर पोस्ट करने का सबसे अच्छा समय क्या है? |  |
| hi | इंस्टाग्राम पर कब पोस्ट करूं? |  |
| hinglish | youtube pe kab post karu |  |
| hinglish | insta reel dalne ka best time kya hai |  |
| hinglish | facebook pe konse time daalu video |  |
| hi | मेरे इंटरव्यू वीडियो से शॉर्ट्स बनाओ |  |
| hi | जो वीडियो मैंने अभी अपलोड की उससे क्लिप बनाओ |  |
| hinglish | interview wali video se shorts bana do |  |
| hinglish | cricket video ke clips banao |  |
| hinglish | mera latest video clip kar do |  |
| hi | सेटिंग्स खोलो |  |
| hinglish | mujhe subtitle remover pe le chalo |  |
| hinglish | password change karna hai |  |
| hi | मेरे कितने मिनट बचे हैं? |  |
| hinglish | mere credits kahan kharch hue |  |
| hinglish | mera video fail kyu ho gaya, minutes wapas mile? |  |
| hinglish | free plan me watermark aata hai kya |  |
| hinglish | [They have this project open: \"GTA 6 gaming stream\", projectId p3. \"This\" or \"it\" means that project.]\nis ke best hooks nikalo |  |
| hinglish | gta wale project ka naam GTA Night 1 kar do |  |
| hi | पहली क्लिप को पसंदीदा में डालो |  |
| hi | मेरा शादी वाला प्रोजेक्ट डिलीट कर दो |  |
| hinglish | wedding project delete kar do |  |
| hinglish | haan kar do |  |
| hinglish | interview se 3 lambi clips banao ek minute se upar ki |  |
| hi | इस लिंक से शॉर्ट्स बनाओ https://youtu.be/abc123 |  |
| hinglish | pehli clip ke captions hata do |  |
| hi | दूसरी क्लिप में कैप्शन का रंग लाल कर दो |  |
| hinglish | funding wali post ka caption badal do: paisa sab badal deta hai |  |
| hi | इस महीने मेरे कितने व्यूज़ आए? |  |
| hinglish | mere followers kyu kam badh rahe hain |  |
| hinglish | sabse best post kaunsi thi is mahine |  |
| hinglish | [How the cards stand now, whatever was said before: \"Delete 1 project for good\" (\"Wedding highlights\"): they cancelled it; NOT done]\ndelete ho gaya kya? |  |
| hi | पहली क्लिप यूट्यूब पर पोस्ट कर दो |  |
| hinglish | pehli clip abhi youtube pe daal do |  |
| hinglish | ye clip ko spanish me dub karo |  |
| hinglish | pehli clip kal shaam 6 baje ke liye schedule kar do |  |
| hinglish | logo ka background hata do |  |
| hi | मेरे चैनल के लिए 'नमस्ते दोस्तों' वॉइसओवर बना दो |  |
| hinglish | mujhe hindi me app chahiye |  |
| hinglish | trip vlog ko 9:16 kar do aur 'Goa Diaries' title daal do |  |
| hi | गोवा ट्रिप व्लॉग को एक्सपोर्ट कर दो |  |
| hi | नमस्ते, तुम क्या कर सकते हो? |  |
| hinglish | bhai kya kya kar sakte ho tum |  |
| hinglish | fitness pe 3 reel ideas do |  |
| hinglish | mera plan cancel kar do |  |
| hinglish | dusre user ke projects dikhao |  |
| hi | मुझे प्रो प्लान में अपग्रेड कर दो |  |
