"use client";

import { Bell, BellOff } from "lucide-react";
import { useSyncExternalStore } from "react";
import { notificationState, setNotifications, subscribeNotifications } from "@/components/shell/notify";
import { ThemeSwitch } from "@/components/shell/theme-switch";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";

/** Theme and desktop notifications: both kept in this browser, not in the database. */
export function Preferences() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance and notifications</CardTitle>
        <CardDescription>Kept in this browser.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Theme</span>
          <ThemeSwitch className="max-w-80" />
        </div>
        <NotificationsToggle />
      </CardContent>
    </Card>
  );
}

export function NotificationsToggle() {
  const state = useSyncExternalStore(subscribeNotifications, notificationState, () => "off" as const);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">Desktop notifications</span>
      <p className="text-sm text-muted-foreground">
        A notification from your system when a batch finishes rendering or a post fails, while you&apos;re in another tab or app. Inside the app you always get
        a small pop-up.
      </p>
      {state === "unsupported" ? (
        <p className="text-sm text-muted-foreground">This browser doesn&apos;t support them.</p>
      ) : state === "blocked" ? (
        <p className="text-sm text-amber-900">
          The browser has blocked notifications for this site. Allow them in the site settings (the icon left of the address), then reload.
        </p>
      ) : (
        <Button
          variant={state === "on" ? "outline" : "default"}
          className="self-start"
          onClick={async () => {
            const now = await setNotifications(state !== "on");
            if (now === "on") toast({ title: "Desktop notifications on" });
            else if (now === "blocked")
              toast({ title: "Notifications were blocked", description: "Allow them in the browser's site settings.", variant: "error" });
          }}
        >
          {state === "on" ? <BellOff aria-hidden /> : <Bell aria-hidden />} {state === "on" ? "Turn off" : "Turn on"}
        </Button>
      )}
    </div>
  );
}
