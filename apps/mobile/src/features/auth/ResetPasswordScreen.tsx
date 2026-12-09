// Set a new password from the emailed reset link (AUTH-011). Android App
// Links open https://clipiro.com/reset-password?token=… here instead of the
// website once /.well-known/assetlinks.json lists the app's signing key. The
// web's rules apply: the link works once, and every device is signed out.

import { passwordSchema } from "@clipiro/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button, ErrorBanner, TextField } from "@/components";
import { auth } from "@/lib/api";
import { colors, type } from "@/theme";
import { AuthScaffold, FooterLink } from "./AuthScaffold";
import { IconTile, Title } from "./ForgotScreen";
import { useSubmit } from "./useSubmit";

export function ResetPasswordScreen() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [done, setDone] = useState(false);
  const { pending, banner, run } = useSubmit();

  const submit = () => {
    const parsed = passwordSchema.safeParse(password);
    const e: typeof errors = {};
    if (!parsed.success) e.password = parsed.error.issues[0]?.message;
    if (confirm !== password) e.confirm = "The passwords don’t match";
    setErrors(e);
    if (e.password || e.confirm || !token) return;
    run(async () => {
      await auth.resetPassword({ token, password });
      setDone(true);
    });
  };

  return (
    <AuthScaffold cardTop={250} backTo="/login" footer={<FooterLink label="Back to log in" onPress={() => router.replace("/login")} />}>
      {!token ? (
        <>
          <IconTile icon="alert" />
          <Title text="This link isn’t complete" />
          <Text style={[type(14, "regular", { color: colors.fgMuted }), styles.center]}>Open the link from the email again, or ask for a new one.</Text>
          <Button label="Send a new link" variant="secondary" fullWidth onPress={() => router.replace("/forgot-password")} />
        </>
      ) : done ? (
        <>
          <IconTile icon="check" />
          <Title text="Password changed" />
          <Text style={[type(14, "regular", { color: colors.fgMuted, lineHeight: 1.55 }), styles.center]} accessibilityLiveRegion="polite">
            You’re signed out everywhere. Log in with your new password.
          </Text>
          <Button label="Log in" icon="arrowRight" fullWidth onPress={() => router.replace("/login")} />
        </>
      ) : (
        <>
          <IconTile icon="key" />
          <View style={{ gap: 6 }}>
            <Title text="Set a new password" />
            <Text style={[type(14, "regular", { color: colors.fgMuted }), styles.center]}>At least 8 characters. Every device signs out once it’s changed.</Text>
          </View>
          {banner ? <ErrorBanner message={banner.message} onRetry={banner.retry ? submit : undefined} /> : null}
          <TextField label="New password" leadingIcon="lock" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" textContentType="newPassword" error={errors.password} />
          <TextField label="Confirm password" leadingIcon="lock" value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" returnKeyType="done" onSubmitEditing={submit} error={errors.confirm} />
          <Button label="Change password" icon="arrowRight" fullWidth loading={pending} onPress={submit} />
        </>
      )}
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({ center: { textAlign: "center" } });
