import { useEffect } from 'react';

export function AiFloatPrivacyPage() {
  useEffect(() => {
    document.title = 'AiFloat Privacy Policy | Voice and AI Writing';
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute(
        'content',
        'How AiFloat handles voice input, visible messages, AI requests and account data, and how to request deletion.'
      );
    }
  }, []);

  return (
    <div className="min-h-screen w-full bg-[#f5f7fc] text-[#26354d] font-sans text-[17px] leading-[1.65]">
      <main className="max-w-[800px] mx-auto px-[clamp(20px,5vw,52px)] py-[clamp(22px,6vw,68px)] bg-white border-t-[5px] border-[#4641ce]">
        <header className="border-b border-[#dae0ed] pb-4">
          <small className="text-[#536176] text-xs tracking-wide">
            ANDROID APP &nbsp; / &nbsp; pro.aifloat.app
          </small>
          <h1 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-[clamp(34px,6vw,52px)] my-[0.35em]">
            AiFloat Privacy Policy
          </h1>
          <small className="text-[#536176] text-sm">Last updated 28 December 2026</small>
          <p className="my-[0.75em]">
            AiFloat helps you dictate, translate and rewrite text in Android apps. This policy explains what we process when you use AiFloat, who receives it and how you can control it. This page covers AiFloat only. TaskBill hosts this page.
          </p>
          <nav className="flex flex-wrap gap-x-5 gap-y-1.5 text-[15px]">
            <a href="#controls" className="text-[#3635b5] underline underline-offset-[3px] break-words">
              Permission settings
            </a>
            <a href="#delete" className="text-[#3635b5] underline underline-offset-[3px] break-words">
              Delete my account or data
            </a>
          </nav>
        </header>

        <aside className="p-5 bg-[#eff3ff] rounded-[15px] mt-[26px]">
          <strong className="text-[#182240]">Before you use AiFloat in another app</strong>
          <p className="my-[0.75em]">
            Context Awareness is on by default in version 1.0.1. With accessibility access enabled, an AI request may include your draft and recent messages visible on screen, including words written by other people. To limit what you share, switch off Context Awareness in AiFloat preferences before using the assistant.
          </p>
          <p className="my-0">
            Avoid dictating or processing passwords, one-time codes, payment details or private conversations you do not have permission to share.
          </p>
        </aside>

        <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          Voice input and microphone
        </h2>
        <p className="my-[0.75em]">
          When you start dictation, AiFloat uses the microphone and Android’s speech recognition service to convert speech into text. The recognition service may process audio on your device or send it to its servers, depending on the provider, device and language. Spoken words and surrounding sounds may be captured while the microphone is active. Stop dictation when finished.
        </p>
        <p className="my-[0.75em]">
          AiFloat uses the resulting text for your writing request. The speech provider’s policies govern how it handles audio. If Google provides speech recognition on your device, see{' '}
          <a href="https://policies.google.com/privacy" className="text-[#3635b5] underline underline-offset-[3px] break-words">
            Google’s Privacy Policy
          </a>
          .
        </p>

        <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          Accessibility, floating controls and clipboard
        </h2>
        <p className="my-[0.75em]">
          Android accessibility access lets AiFloat detect the active app, keyboard and editable field, inspect visible text and insert or replace text when you choose to apply a result. The floating assistant uses permission to appear over other apps. A foreground service keeps the assistant available while you switch apps. Notifications can show service status and updates.
        </p>
        <p className="my-[0.75em]">
          With Context Awareness enabled, AiFloat may include the app name, input field label, current draft and excerpts from visible chats or emails in the request to help the AI choose appropriate wording. AiFloat checks for password fields and sensitive apps, but these checks may miss content. Switching off context still allows the text you submit to be processed.
        </p>
        <p className="my-[0.75em]">
          Copying a result or using clipboard-assisted insertion may place text on the Android clipboard. Other apps with clipboard access may be able to read it.
        </p>

        <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          AI providers and personal API keys
        </h2>
        <p className="my-[0.75em]">
          To generate a translation or rewrite, AiFloat sends your submitted text, writing instructions and any included context to Google Gemini or OpenAI. The provider depends on your settings and the available API keys. If the selected provider has no valid key configured, AiFloat may use the other configured provider. These services may also receive technical information such as your IP address and request time.
        </p>
        <p className="my-[0.75em]">
          If you add a personal API key, AiFloat stores it in local app preferences and uses it to authenticate requests to the corresponding provider. Keep your device secure. If a key is exposed, revoke it through the provider. Removing a key from AiFloat does not revoke it with the provider.
        </p>
        <p className="my-[0.75em]">
          Provider retention and use of requests can vary by account and service terms. Review{' '}
          <a href="https://ai.google.dev/gemini-api/terms" className="text-[#3635b5] underline underline-offset-[3px] break-words">
            Gemini API terms
          </a>{' '}
          and{' '}
          <a href="https://openai.com/policies/privacy-policy/" className="text-[#3635b5] underline underline-offset-[3px] break-words">
            OpenAI’s Privacy Policy
          </a>{' '}
          before submitting sensitive information.
        </p>

        <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          Account and service records
        </h2>
        <ul className="list-disc pl-[22px] space-y-2.5">
          <li>
            <strong className="text-[#182240]">Sign-in.</strong> Google and Firebase Authentication process sign-in credentials. AiFloat uses an account identifier, email address, display name and account timestamps to identify you and maintain your profile.
          </li>
          <li>
            <strong className="text-[#182240]">Service operation.</strong> We use Google Firebase services, including Firestore, Cloud Functions and App Check, to store account records, operate features and check that requests come from a legitimate app. These services may process device, network and app identifiers.
          </li>
          <li>
            <strong className="text-[#182240]">Credits and past purchases.</strong> Where applicable, credit balances, usage history, product and order IDs, purchase tokens and subscription status help verify purchases, restore access and resolve disputes.
          </li>
          <li>
            <strong className="text-[#182240]">Preferences.</strong> Your device stores settings such as speech language, writing style, provider choice and floating button position.
          </li>
          <li>
            <strong className="text-[#182240]">Support.</strong> If you contact us, we use your email address and the details you provide to respond and resolve your request.
          </li>
        </ul>
        <p className="my-[0.75em]">
          Service providers may process data outside your country. We may also disclose relevant records when required by law or to investigate fraud and protect users. See{' '}
          <a href="https://firebase.google.com/support/privacy" className="text-[#3635b5] underline underline-offset-[3px] break-words">
            Firebase privacy information
          </a>
          .
        </p>

        <h2 id="controls" className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          Your controls
        </h2>
        <ul className="list-disc pl-[22px] space-y-2.5">
          <li>In AiFloat preferences, turn off Context Awareness or remove personal API keys.</li>
          <li>
            In Android Settings, open Apps, then AiFloat, to change microphone or notification permissions. Under Accessibility, disable the AiFloat service. Under Special app access, turn off display over other apps. Menu names vary by device.
          </li>
          <li>
            Disabling these permissions can prevent dictation, floating controls or automatic text insertion from working.
          </li>
        </ul>

        <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          Storage, security and retention
        </h2>
        <p className="my-[0.75em]">
          AiFloat uses HTTPS for AI requests and authenticated access for account services. No storage or transmission method is completely secure.
        </p>
        <p className="my-[0.75em]">
          Local settings and keys remain until you remove them, clear app storage or uninstall the app. Signing out does not erase local preferences or remote records. Account and usage records are kept while needed to provide the account and handle requests. Support correspondence is kept as needed to resolve the issue. AI and speech providers apply their own retention rules to information they receive.
        </p>

        <section id="delete" className="p-5 bg-[#eff3ff] rounded-[15px] mt-[26px]">
          <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-0 mb-[0.6em]">
            Delete your AiFloat account or data
          </h2>
          <p className="my-[0.75em]">
            Email{' '}
            <a
              href="mailto:fixfly.in@gmail.com?subject=Delete%20my%20AiFloat%20account"
              className="text-[#3635b5] underline underline-offset-[3px] break-words"
            >
              fixfly.in@gmail.com
            </a>{' '}
            from your registered address with the subject{' '}
            <strong className="text-[#182240]">Delete my AiFloat account</strong>. To delete only specific information, tell us which records you want removed. Never send passwords, API keys or verification codes.
          </p>
          <p className="my-[0.75em]">
            We may verify account ownership. After verification, we will delete your AiFloat sign-in account and associated profile, credit history and other linked records for a full deletion request. We may retain limited transaction or security records for as long as required by law or necessary to resolve a dispute or investigate fraud. We will explain any applicable exceptions when responding.
          </p>
          <p className="my-[0.75em]">
            Clear app storage separately to remove local settings and keys. Uninstalling alone does not delete your online account. Deleting AiFloat does not delete your Google or AI provider accounts.
          </p>
        </section>

        <h2 className="text-[#121f39] font-bold leading-[1.2] tracking-[-0.035em] text-2xl mt-[1.6em] mb-[0.6em]">
          Questions and policy updates
        </h2>
        <p className="my-[0.75em]">
          For questions, access or correction requests, contact AiFloat at{' '}
          <a href="mailto:fixfly.in@gmail.com" className="text-[#3635b5] underline underline-offset-[3px] break-words">
            fixfly.in@gmail.com
          </a>
          . We will post changes on this page and update the date above.
        </p>

        <footer className="mt-8 text-[15px]">
          <a href="#delete" className="text-[#3635b5] underline underline-offset-[3px] break-words">
            Request account or data deletion
          </a>
        </footer>
      </main>
    </div>
  );
}
