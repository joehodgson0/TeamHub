import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createEventSchema, type CreateEvent } from "@shared/schema";
import { addEventDuration, DEFAULT_EVENT_DURATION_MINUTES, EVENT_DURATION_OPTIONS } from "@shared/event-duration";
import { z } from "zod";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

interface CreateClubEventModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const eventTypes = [
  { value: "match", label: "Match" },
  { value: "tournament", label: "Tournament" },
  { value: "training", label: "Training" },
  { value: "social", label: "Social Event" },
];

export default function CreateClubEventModal({ open, onOpenChange }: CreateClubEventModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [duration, setDuration] = useState(String(DEFAULT_EVENT_DURATION_MINUTES));
  const initialStartTime = new Date();

  const createEventMutation = useMutation({
    mutationFn: async (eventData: unknown) => {
      const clubId = user?.activeClubId || user?.clubId;
      if (!clubId) throw new Error("Select a club before adding a club-wide event");
      const response = await apiRequest("POST", `/api/clubs/${clubId}/events`, eventData);
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.event;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
      queryClient.invalidateQueries({ queryKey: ["/api/events/all-session"] });
      queryClient.invalidateQueries({ queryKey: ["/api/events/upcoming-session"] });
      queryClient.invalidateQueries({ queryKey: ["/api/clubs", user?.activeClubId || user?.clubId, "calendar"] });
    },
  });

  const form = useForm<CreateEvent & { homeAway: string }>({
    resolver: zodResolver(createEventSchema.extend({
      homeAway: z.string().optional(),
    })),
    defaultValues: {
      type: "training",
      friendly: false,
      name: "",
      opponent: "",
      location: "",
      startTime: initialStartTime,
      endTime: addEventDuration(initialStartTime, DEFAULT_EVENT_DURATION_MINUTES),
      additionalInfo: "",
      homeAway: "home",
    },
  });

  const selectedType = form.watch("type");

  const onSubmit = async (data: CreateEvent & { homeAway: string }) => {
    const endTime = duration === "custom"
      ? data.endTime
      : addEventDuration(data.startTime, Number(duration));

    if (!(endTime instanceof Date) || !Number.isFinite(endTime.getTime()) || endTime <= data.startTime) {
      form.setError("endTime", { message: "End time must be after start time." });
      return;
    }

    try {
      await createEventMutation.mutateAsync({
        type: data.type,
        friendly: data.friendly || false,
        name: data.name,
        opponent: data.opponent || undefined,
        location: data.location,
        startTime: data.startTime,
        endTime,
        additionalInfo: data.additionalInfo || undefined,
        homeAway: data.homeAway || undefined,
      });
      toast({
        title: "Club-wide event created",
        description: `${data.name || "The event"} is now on the club calendar.`,
      });
      form.reset({
        type: "training",
        friendly: false,
        name: "",
        opponent: "",
        location: "",
        startTime: new Date(),
        endTime: addEventDuration(new Date(), DEFAULT_EVENT_DURATION_MINUTES),
        additionalInfo: "",
        homeAway: "home",
      });
      setDuration(String(DEFAULT_EVENT_DURATION_MINUTES));
      onOpenChange(false);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Could not create club-wide event",
        description: error instanceof Error ? error.message : "Please try again.",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="modal-create-club-event">
        <DialogHeader>
          <DialogTitle>Add club-wide event</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" data-testid="form-create-club-event">
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Event Type</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger data-testid="select-club-event-type">
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {eventTypes.map((type) => (
                        <SelectItem key={type.value} value={type.value}>
                          {type.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            {selectedType === "match" && (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="club-wide-match-trialist-warning">
                Trialist parents will not see a club-wide match. Create a team fixture if trialists should be invited.
              </p>
            )}

            {selectedType === "match" && (
              <FormField
                control={form.control}
                name="friendly"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                    <FormControl>
                      <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                    <FormLabel>Friendly</FormLabel>
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g., Club presentation evening" data-testid="input-club-event-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {selectedType === "match" && (
              <FormField
                control={form.control}
                name="opponent"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Opponent</FormLabel>
                    <FormControl>
                      <Input placeholder="Opponent name" data-testid="input-club-event-opponent" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="location"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Location</FormLabel>
                  <FormControl>
                    <Input placeholder="Venue or full address" data-testid="input-club-event-location" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="startTime"
              render={({ field }) => {
                const toLocal = (d: Date) => {
                  const pad = (n: number) => String(n).padStart(2, "0");
                  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                };
                return (
                  <FormItem>
                    <FormLabel>Start Date & Time</FormLabel>
                    <FormControl>
                      <Input
                        type="datetime-local"
                        data-testid="input-club-event-start"
                        value={field.value instanceof Date ? toLocal(field.value) : field.value}
                        onChange={(e) => {
                          const startTime = new Date(e.target.value);
                          field.onChange(startTime);
                          if (duration !== "custom" && Number.isFinite(startTime.getTime())) {
                            form.setValue("endTime", addEventDuration(startTime, Number(duration)));
                          }
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                );
              }}
            />

            <div className="space-y-2">
              <label htmlFor="club-event-duration" className="text-sm font-medium leading-none">Duration</label>
              <Select
                value={duration}
                onValueChange={(value) => {
                  setDuration(value);
                  if (value !== "custom") {
                    form.setValue("endTime", addEventDuration(form.getValues("startTime"), Number(value)));
                  }
                }}
              >
                <SelectTrigger id="club-event-duration" data-testid="select-club-event-duration">
                  <SelectValue placeholder="Select duration" />
                </SelectTrigger>
                <SelectContent>
                  {EVENT_DURATION_OPTIONS.map((option) => (
                    <SelectItem key={option.minutes} value={String(option.minutes)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <FormField
              control={form.control}
              name="additionalInfo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Additional Information</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Optional details for the club" data-testid="input-club-event-info" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end space-x-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" disabled={createEventMutation.isPending} data-testid="button-save-club-event">
                {createEventMutation.isPending ? "Saving..." : "Add to club calendar"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
