import { redirect } from "next/navigation";
import { Card, CardTitle, CardSubtitle, Container } from "@/design";
import { auth } from "@/auth";
import { signInWithGoogle } from "./actions";
import { GoogleSignIn } from "./GoogleSignIn";

export default async function LoginPage() {
  // Already signed in? Don't show the sign-in card again — send them to their
  // entry (view/edit their own lineup), which is where a returning user expects
  // to land, not the sign-up screen.
  const session = await auth();
  if (session?.user?.email) redirect("/entry");

  return (
    <Container className="py-8">
      <Card>
        <CardTitle>Sign in</CardTitle>
        <CardSubtitle>Use your Google account — no password to remember.</CardSubtitle>

        <GoogleSignIn action={signInWithGoogle} path="/login" />
      </Card>
    </Container>
  );
}
