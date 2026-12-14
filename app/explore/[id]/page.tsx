import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, MapPin, Star, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import SaveDestinationButton from "@/components/save-destination-button";

type DestinationPageProps = {
  params: Promise<{
    id: string;
  }>;
};

type Place = {
  id: string;
  destination_id: string;
  name: string;
  category: string | null;
  description: string | null;
  image_url: string | null;
  rating: number | null;
  estimated_cost: number | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
};

function formatCost(value: number | null) {
  const cost = Math.max(0, Number(value ?? 0));

  if (cost === 0) {
    return "Free";
  }

  return `₹${Math.round(cost).toLocaleString("en-IN")}`;
}

function categoryLabel(category: string | null) {
  if (!category) {
    return "Experience";
  }

  return category;
}

export default async function DestinationPage({
  params,
}: DestinationPageProps) {
  const { id } = await params;

  const supabase = await createClient();

  const { data: destination, error: destinationError } = await supabase
    .from("destinations")
    .select("id, name, country, description, image_url")
    .eq("id", id)
    .maybeSingle();

  if (destinationError) {
    console.error("Failed to load destination:", destinationError);
  }

  if (!destination) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
        <div className="max-w-md text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-slate-100">
            <MapPin className="text-slate-400" size={28} />
          </div>

          <h1 className="mt-6 text-3xl font-bold text-slate-950">
            Destination not found
          </h1>

          <p className="mt-3 text-slate-500">
            We couldn&apos;t find this destination. Please return to Explore
            and choose a destination again.
          </p>

          <Link
            href="/explore"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            <ArrowLeft size={16} />
            Back to explore
          </Link>
        </div>
      </main>
    );
  }

  const { data: places, error: placesError } = await supabase
    .from("places")
    .select(
      "id, destination_id, name, category, description, image_url, rating, estimated_cost, latitude, longitude, address"
    )
    .eq("destination_id", destination.id)
    .order("rating", { ascending: false });

  if (placesError) {
    console.error("Failed to load places:", placesError);
  }

  const destinationPlaces = (places ?? []) as Place[];

  const categories = Array.from(
    new Set(
      destinationPlaces
        .map((place) => place.category)
        .filter((category): category is string => Boolean(category))
    )
  );

  return (
    <main className="min-h-screen bg-slate-50">
      {/* Hero */}
      <section className="relative h-[560px] overflow-hidden">
        {destination.image_url ? (
          <Image
            src={destination.image_url}
            alt={destination.name}
            fill
            priority
            sizes="100vw"
            className="object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-slate-900" />
        )}

        <div className="absolute inset-0 bg-black/40" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

        <div className="relative z-10 mx-auto flex h-full max-w-7xl flex-col justify-between px-5 pb-12 pt-8 lg:px-8">
          <Link
            href="/explore"
            className="flex w-fit items-center gap-2 rounded-full bg-black/25 px-4 py-2.5 text-sm font-medium text-white backdrop-blur-md transition hover:bg-black/40"
          >
            <ArrowLeft size={17} />
            Back to explore
          </Link>

          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
            <div>
              <div className="mb-4 flex items-center gap-2 text-sm font-medium text-white/80">
                <MapPin size={16} />
                {destination.country}
              </div>

              <h1 className="text-5xl font-bold tracking-tight text-white sm:text-7xl">
                {destination.name}
              </h1>

              <p className="mt-4 max-w-2xl text-base leading-7 text-white/75 sm:text-lg">
                Discover places, experiences and attractions for your next{" "}
                {destination.name} trip.
              </p>
            </div>

            <SaveDestinationButton destinationId={destination.id} />
          </div>
        </div>
      </section>

      {/* Main content */}
      <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[1fr_360px]">
          {/* Left */}
          <div>
            {/* About */}
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-500">
                About
              </p>

              <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-600">
                {destination.description ||
                  `Explore ${destination.name} and discover its best attractions, experiences and places to visit.`}
              </p>
            </div>

            {/* Places */}
            <div className="mt-14">
              <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Discover
                  </p>

                  <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
                    Places to visit
                  </h2>

                  <p className="mt-2 text-sm leading-6 text-slate-500">
                    Explore attractions and experiences available in{" "}
                    {destination.name}.
                  </p>
                </div>

                <div className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200">
                  {destinationPlaces.length} places
                </div>
              </div>

              {/* Categories */}
              {categories.length > 0 && (
                <div className="mt-6 flex flex-wrap gap-2">
                  <span className="rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white">
                    All places
                  </span>

                  {categories.map((category) => (
                    <span
                      key={category}
                      className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200"
                    >
                      {category}
                    </span>
                  ))}
                </div>
              )}

              {/* Places grid */}
              {destinationPlaces.length > 0 ? (
                <div className="mt-8 grid gap-6 sm:grid-cols-2">
                  {destinationPlaces.map((place) => (
                    <article
                      key={place.id}
                      className="group overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200 transition duration-300 hover:-translate-y-1 hover:shadow-xl"
                    >
                      <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                        {place.image_url ? (
                          <Image
                            src={place.image_url}
                            alt={place.name}
                            fill
                            sizes="(max-width: 640px) 100vw, 50vw"
                            className="object-cover transition duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center bg-gradient-to-br from-slate-100 via-slate-200 to-slate-300">
                            <div className="text-center">
                              <MapPin
                                size={34}
                                className="mx-auto text-slate-400"
                              />

                              <p className="mt-2 text-xs font-medium text-slate-400">
                                {destination.name}
                              </p>
                            </div>
                          </div>
                        )}

                        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/50 to-transparent" />

                        <div className="absolute left-4 top-4">
                          <span className="rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm backdrop-blur">
                            {categoryLabel(place.category)}
                          </span>
                        </div>
                      </div>

                      <div className="p-5">
                        <div className="flex items-start justify-between gap-4">
                          <h3 className="text-xl font-bold text-slate-950">
                            {place.name}
                          </h3>

                          {place.rating !== null && (
                            <div className="flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                              <Star size={13} fill="currentColor" />
                              {Number(place.rating).toFixed(1)}
                            </div>
                          )}
                        </div>

                        <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-500">
                          {place.description ||
                            "Discover this experience and add it to your travel plans."}
                        </p>

                        <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                          <div className="flex items-center gap-2 text-sm text-slate-500">
                            <Wallet size={15} />
                            Estimated cost
                          </div>

                          <span className="text-sm font-bold text-slate-900">
                            {formatCost(place.estimated_cost)}
                          </span>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="mt-8 rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
                  <MapPin
                    size={32}
                    className="mx-auto text-slate-400"
                  />

                  <p className="mt-4 font-semibold text-slate-800">
                    No places added yet.
                  </p>

                  <p className="mt-2 text-sm text-slate-500">
                    Places for this destination will appear here.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Sidebar */}
          <aside>
            <div className="sticky top-8 overflow-hidden rounded-3xl bg-slate-950 p-7 text-white shadow-xl">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10">
                <MapPin size={20} />
              </div>

              <p className="mt-6 text-sm font-semibold uppercase tracking-[0.16em] text-white/50">
                Ready to go?
              </p>

              <h2 className="mt-3 text-2xl font-bold">
                Plan your {destination.name} trip.
              </h2>

              <p className="mt-3 text-sm leading-6 text-white/60">
                Tell SafarNama Holidays your trip details and let AI build a plan
                around your budget, interests and travel style.
              </p>

              <div className="mt-6 rounded-2xl bg-white/5 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-white/50">Places discovered</span>

                  <span className="font-semibold text-white">
                    {destinationPlaces.length}
                  </span>
                </div>

                {categories.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {categories.slice(0, 4).map((category) => (
                      <span
                        key={category}
                        className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-white/70"
                      >
                        {category}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <Link
                href={`/planner?destination=${destination.id}`}
                className="mt-7 flex w-full items-center justify-center gap-2 rounded-2xl bg-white px-5 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-100"
              >
                Start planning
              </Link>
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}