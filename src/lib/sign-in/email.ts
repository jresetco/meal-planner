import { Resend } from 'resend'
import { CODE_MINUTES, LINK_MINUTES } from './rules'

/** Send the link and the code. Throws when the mail service refuses. */
export async function sendSignInEmail({ to, url, code }: { to: string; url: string; code: string }): Promise<void> {
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({
    from: process.env.APP_AUTH_FROM_EMAIL || 'Meal Planner <no-reply@resend.dev>',
    to,
    subject: 'Your Meal Planner sign-in link and code',
    text: [
      `Open this link and press "Sign in":\n\n${url}`,
      `Or type this code on the sign-in page, for example in the app on your Home Screen:\n\n${code}`,
      `The link expires in ${LINK_MINUTES} minutes and the code in ${CODE_MINUTES}. Using one of them turns off the other.`,
      "Didn't try to sign in? Ignore this email, and don't give the code to anyone.",
    ].join('\n\n'),
  })
  if (error) throw new Error(`Resend: ${error.name}`)
}
