"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { ArrowUpRight, MapPin } from "lucide-react";

type Destination = {
  id: string;
  name: string;
  country: string;
  description: string | null;
  image_url: string | null;
};

function getImageUrl(imageUrl: string | null) {
  if (!imageUrl) {
    return null;
  }

  if (imageUrl.includes("images.unsplash.com")) {
    const separator = imageUrl.includes("?") ? "&" : "?";

    return `${imageUrl}${separator}auto=format&fit=crop&w=1200&q=80`;
  }

  return imageUrl;
}

export default function DestinationCard({
  destination,
}: {
  destination: Destination;
}) {
  const [imageError, setImageError] = useState(false);

  const imageUrl = getImageUrl(destination.image_url);
  const showImage = imageUrl && !imageError;

  return (
    <Link
      href={`/explore/${destination.id}`}
      className="group block overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/80 transition duration-300 hover:-translate-y-1 hover:shadow-xl"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-slate-200">
        {showImage ? (
          <Image
            src={imageUrl}
            alt={destination.name}
            fill
            unoptimized
            onError={() => setImageError(true)}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover transition duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-gradient-to-br from-slate-100 via-slate-200 to-slate-300">
            <div className="text-center">
              <MapPin
                size={40}
                className="mx-auto text-slate-400"
              />

              <p className="mt-3 text-sm font-semibold text-slate-500">
                {destination.name}
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Image unavailable
              </p>
            </div>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

        <div className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 backdrop-blur">
          Explore
        </div>

        <div className="absolute bottom-4 left-4 flex items-center gap-1.5 text-sm text-white">
          <MapPin size={15} />
          <span>{destination.country}</span>
        </div>

        <div className="absolute bottom-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-900 opacity-0 transition duration-300 group-hover:opacity-100">
          <ArrowUpRight size={17} />
        </div>
      </div>

      <div className="p-5">
        <h3 className="text-xl font-semibold tracking-tight text-slate-900">
          {destination.name}
        </h3>

        <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-500">
          {destination.description}
        </p>
      </div>
    </Link>
  );
}