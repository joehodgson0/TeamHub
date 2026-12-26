import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import CreateFixtureModal from "@/components/modals/create-fixture-modal";
import CreateClubEventModal from "@/components/modals/create-club-event-modal";
import FixtureList from "@/components/events/fixture-list";

export default function Events() {
  const { hasRole, isClubManager } = useAuth();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showClubEventModal, setShowClubEventModal] = useState(false);

  const canCreateFixture = hasRole("coach");

  return (
    <div className="space-y-6" data-testid="events-page">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="heading-events">Club calendar</h1>
          <p className="text-sm text-muted-foreground">Club-wide events, team sessions, fixtures, and socials in one list.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isClubManager && (
            <Button variant="outline" onClick={() => setShowClubEventModal(true)} data-testid="button-add-club-event">
              <Plus className="w-4 h-4 mr-1" />
              Add club event
            </Button>
          )}
          {canCreateFixture && (
            <Button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center space-x-2"
              data-testid="button-add-event"
            >
              <Plus className="w-4 h-4" />
              <span>Add team event</span>
            </Button>
          )}
        </div>
      </div>

      <FixtureList />

      <CreateFixtureModal
        open={showCreateModal}
        onOpenChange={setShowCreateModal}
      />
      <CreateClubEventModal open={showClubEventModal} onOpenChange={setShowClubEventModal} />
    </div>
  );
}
