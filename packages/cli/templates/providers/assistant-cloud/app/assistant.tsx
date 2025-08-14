"use client";

import { AssistantRuntimeProvider, AssistantCloud } from "@assistant-ui/react";
import { useChatRuntime } from "@assistant-ui/react-ai-sdk-v4";
import { Thread } from "@/components/assistant-ui/thread";
import { ThreadList } from "@/components/assistant-ui/thread-list";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { PanelLeftOpen } from "lucide-react";

const cloud = new AssistantCloud({
  baseUrl: process.env["NEXT_PUBLIC_ASSISTANT_BASE_URL"]!,
  anonymous: true,
});

const MainContent = () => {
  const { state } = useSidebar();

  return (
    <>
      <SidebarTrigger
        className={`left-2.25 top-2.25 absolute z-10 m-2 transition-all duration-150 ${
          state === "expanded"
            ? "pointer-events-none -translate-x-12 opacity-0"
            : "translate-x-0"
        }`}
      >
        <PanelLeftOpen className="size-4" />
      </SidebarTrigger>
      <Thread />
    </>
  );
};

export function Assistant() {
  const runtime = useChatRuntime({
    cloud,
    api: "/api/chat",
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <SidebarProvider>
        <div className="flex h-dvh w-full pr-0.5">
          <AppSidebar />
          <SidebarInset>
            <MainContent />
          </SidebarInset>
        </div>
      </SidebarProvider>
    </AssistantRuntimeProvider>
  );
}
