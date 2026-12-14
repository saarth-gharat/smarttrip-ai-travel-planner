import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  AIServiceError,
  generateGeminiJson,
  getCachedAIResult,
  stableRequestKey,
} from "@/lib/ai/gemini";

type ItineraryRequest = {
  destination: string;
  country?: string;
  days: number;
  people: number;
  budget: number;
  interests: string[];
  selectedArea: string;
  selectedHotel: string;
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

type FallbackActivity = {
  title: string;
  description: string;
  location: string;
  startTime: string;
  endTime: string;
  estimatedCostPerPerson: number;
  category: string;
};

type FallbackDay = {
  day: number;
  title: string;
  summary: string;
  activities: FallbackActivity[];
  estimatedDailyCostPerPerson: number;
};

type FallbackItinerary = {
  title: string;
  overview: string;
  days: FallbackDay[];
  estimatedActivityCost: number;
  estimatedTransportCost: number;
  estimatedFoodCost: number;
  estimatedMiscellaneousCost: number;
  estimatedTotalWithoutHotel: number;
  budgetAdvice: string;
};

function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function interestMatchesPlace(place: Place, interests: string[]) {
  const category = normalize(place.category || "");
  const name = normalize(place.name);
  const description = normalize(place.description || "");

  return interests.some((interest) => {
    const normalizedInterest = normalize(interest);

    if (!normalizedInterest) {
      return false;
    }

    return (
      category.includes(normalizedInterest) ||
      normalizedInterest.includes(category) ||
      name.includes(normalizedInterest) ||
      description.includes(normalizedInterest)
    );
  });
}

function formatPlaceLocation(place: Place, selectedArea: string) {
  if (place.address?.trim()) {
    return place.address.trim();
  }

  if (selectedArea.trim()) {
    return selectedArea.trim();
  }

  return place.name;
}

function safeCost(value: number | null) {
  const cost = Number(value ?? 0);

  if (!Number.isFinite(cost) || cost < 0) {
    return 0;
  }

  return Math.round(cost);
}

function categoryForActivity(place: Place) {
  return place.category?.trim() || "Sightseeing";
}

function descriptionForActivity(place: Place) {
  return (
    place.description?.trim() ||
    `Explore ${place.name} and experience this part of the destination.`
  );
}

function buildFallbackItinerary({
  destination,
  days,
  people,
  budget,
  interests,
  selectedArea,
  selectedHotel,
  places,
}: {
  destination: string;
  days: number;
  people: number;
  budget: number;
  interests: string[];
  selectedArea: string;
  selectedHotel: string;
  places: Place[];
}): FallbackItinerary {
  const matchingPlaces = places.filter((place) =>
    interestMatchesPlace(place, interests)
  );

  const nonMatchingPlaces = places.filter(
    (place) => !interestMatchesPlace(place, interests)
  );

  const orderedPlaces = [...matchingPlaces, ...nonMatchingPlaces];

  const rankedPlaces = orderedPlaces
    .map((place, index) => ({
      place,
      index,
      rating: Number(place.rating ?? 0),
      interestMatch: interestMatchesPlace(place, interests) ? 1 : 0,
    }))
    .sort((a, b) => {
      if (b.interestMatch !== a.interestMatch) {
        return b.interestMatch - a.interestMatch;
      }

      if (b.rating !== a.rating) {
        return b.rating - a.rating;
      }

      return a.index - b.index;
    })
    .map((item) => item.place);

  const availablePlaces =
    rankedPlaces.length > 0
      ? rankedPlaces
      : [
          {
            id: "fallback-placeholder",
            destination_id: "",
            name: destination,
            category: "Local exploration",
            description: `Explore ${destination} around your selected area.`,
            image_url: null,
            rating: null,
            estimated_cost: 0,
            latitude: null,
            longitude: null,
            address: selectedArea,
          },
        ];

  const activitiesPerDay = availablePlaces.length >= 3 ? 3 : 2;

  const dailyActivityCosts: number[] = [];
  const dailyTransportCosts: number[] = [];
  const dailyFoodCosts: number[] = [];
  const dailyMiscCosts: number[] = [];

  const itineraryDays: FallbackDay[] = [];

  for (let dayNumber = 1; dayNumber <= days; dayNumber += 1) {
    const activities: FallbackActivity[] = [];

    for (
      let activityIndex = 0;
      activityIndex < activitiesPerDay;
      activityIndex += 1
    ) {
      const placeIndex =
        ((dayNumber - 1) * activitiesPerDay + activityIndex) %
        availablePlaces.length;

      const place = availablePlaces[placeIndex];

      const timeSlots = [
        {
          startTime: "09:00",
          endTime: "11:00",
        },
        {
          startTime: "13:00",
          endTime: "15:00",
        },
        {
          startTime: "17:00",
          endTime: "19:00",
        },
      ];

      const time = timeSlots[activityIndex];

      activities.push({
        title: place.name,
        description: descriptionForActivity(place),
        location: formatPlaceLocation(place, selectedArea),
        startTime: time.startTime,
        endTime: time.endTime,
        estimatedCostPerPerson: safeCost(place.estimated_cost),
        category: categoryForActivity(place),
      });
    }

    const activityCost = activities.reduce(
      (total, activity) => total + activity.estimatedCostPerPerson,
      0
    );

    const transportCost = 250;
    const foodCost = 500;
    const miscellaneousCost = 100;

    dailyActivityCosts.push(activityCost);
    dailyTransportCosts.push(transportCost);
    dailyFoodCosts.push(foodCost);
    dailyMiscCosts.push(miscellaneousCost);

    itineraryDays.push({
      day: dayNumber,
      title: `Explore ${destination} — Day ${dayNumber}`,
      summary:
        dayNumber === 1
          ? `Start from ${selectedHotel} in ${selectedArea} and explore places that match your interests.`
          : `Continue exploring ${destination} with a balanced mix of sightseeing, experiences and local exploration.`,
      activities,
      estimatedDailyCostPerPerson:
        activityCost + transportCost + foodCost + miscellaneousCost,
    });
  }

  const totalActivityCost = dailyActivityCosts.reduce(
    (total, value) => total + value,
    0
  );

  const totalTransportCost = dailyTransportCosts.reduce(
    (total, value) => total + value,
    0
  );

  const totalFoodCost = dailyFoodCosts.reduce(
    (total, value) => total + value,
    0
  );

  const totalMiscellaneousCost = dailyMiscCosts.reduce(
    (total, value) => total + value,
    0
  );

  const totalPerPerson =
    totalActivityCost +
    totalTransportCost +
    totalFoodCost +
    totalMiscellaneousCost;

  const totalForGroup = totalPerPerson * people;
  const budgetPerPerson = budget / people;

  let budgetAdvice =
    "These are database-based planning estimates rather than live prices. Check current attraction, transport and food prices before booking.";

  if (totalForGroup > budget) {
    budgetAdvice =
      `The database-based activity and daily-cost estimate is above your total budget of ₹${Math.round(
        budget
      ).toLocaleString("en-IN")}. Consider choosing more free attractions, reducing paid activities, or increasing the trip budget. Hotel costs are not included.`;
  } else {
    const remainingBudget = Math.max(0, budget - totalForGroup);

    budgetAdvice =
      `The database-based plan currently estimates about ₹${Math.round(
        totalForGroup
      ).toLocaleString("en-IN")} for ${people} ${
        people === 1 ? "traveler" : "travelers"
      }, excluding the hotel. That leaves approximately ₹${Math.round(
        remainingBudget
      ).toLocaleString("en-IN")} within your total budget. These are estimates, not live prices.`;
  }

  return {
    title: `${destination} ${days}-Day Travel Plan`,
    overview: `A practical ${days}-day plan based on SafarNama Holidays's destination database, your selected area, hotel and interests. The plan prioritizes available places that match your interests and uses database cost estimates where available.`,
    days: itineraryDays,
    estimatedActivityCost: totalActivityCost,
    estimatedTransportCost: totalTransportCost,
    estimatedFoodCost: totalFoodCost,
    estimatedMiscellaneousCost: totalMiscellaneousCost,
    estimatedTotalWithoutHotel: totalPerPerson,
    budgetAdvice: `${budgetAdvice} Your approximate budget per person is ₹${Math.round(
      budgetPerPerson
    ).toLocaleString("en-IN")}.`,
  };
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    /*
     * Authentication is optional for itinerary generation.
     *
     * The itinerary can be generated for an anonymous user. If a user is
     * logged in, we use their ID for request caching. If not, we use a
     * shared anonymous cache key.
     */
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const userId = user?.id ?? "anonymous";

    const body = (await request.json()) as ItineraryRequest;

    const destination = body.destination?.trim();
    const country = body.country?.trim() || "";
    const days = Number(body.days);
    const people = Number(body.people);
    const budget = Number(body.budget);

    const interests = Array.isArray(body.interests)
      ? body.interests
          .map((interest) => String(interest).trim())
          .filter(Boolean)
      : [];

    const selectedArea = body.selectedArea?.trim();
    const selectedHotel = body.selectedHotel?.trim();

    if (!destination) {
      return NextResponse.json(
        { error: "Destination is required." },
        { status: 400 }
      );
    }

    if (!Number.isInteger(days) || days < 1 || days > 60) {
      return NextResponse.json(
        { error: "Days must be between 1 and 60." },
        { status: 400 }
      );
    }

    if (!Number.isInteger(people) || people < 1 || people > 50) {
      return NextResponse.json(
        { error: "Number of people must be between 1 and 50." },
        { status: 400 }
      );
    }

    if (!Number.isFinite(budget) || budget <= 0) {
      return NextResponse.json(
        { error: "Budget must be greater than 0." },
        { status: 400 }
      );
    }

    if (interests.length === 0) {
      return NextResponse.json(
        { error: "At least one interest is required." },
        { status: 400 }
      );
    }

    if (!selectedArea) {
      return NextResponse.json(
        { error: "Please select an area." },
        { status: 400 }
      );
    }

    if (!selectedHotel) {
      return NextResponse.json(
        { error: "Please select a hotel." },
        { status: 400 }
      );
    }

    const { data: destinationRow, error: destinationError } =
      await supabase
        .from("destinations")
        .select("id, name, country")
        .ilike("name", destination)
        .limit(1)
        .maybeSingle();

    if (destinationError) {
      console.error(
        "Failed to load destination for itinerary:",
        destinationError
      );
    }

    let places: Place[] = [];

    if (destinationRow?.id) {
      const {
        data: destinationPlaces,
        error: placesError,
      } = await supabase
        .from("places")
        .select(
          "id, destination_id, name, category, description, image_url, rating, estimated_cost, latitude, longitude, address"
        )
        .eq("destination_id", destinationRow.id)
        .order("rating", { ascending: false });

      if (placesError) {
        console.error(
          "Failed to load places for itinerary:",
          placesError
        );
      } else {
        places = (destinationPlaces ?? []) as Place[];
      }
    }

    const prompt = `
You are SafarNama Holidays's AI itinerary engine.

Create a practical day-by-day travel itinerary based on the user's
destination, selected area, selected hotel, interests, number of travelers,
trip length and total budget.

TRIP INFORMATION:

Destination: ${destination}
Country: ${country || destinationRow?.country || "Unknown"}
Trip length: ${days} days
Travelers: ${people}
Total budget: ₹${budget}
Interests: ${interests.join(", ")}

SELECTED AREA:
${selectedArea}

SELECTED HOTEL:
${selectedHotel}

IMPORTANT:

- The traveler is staying around the selected hotel and area.
- Organize activities geographically where possible.
- Avoid unnecessary backtracking.
- Prioritize the user's selected interests.
- Include realistic travel time between activities.
- Do not overload each day.
- Include meals when appropriate.
- Include free/low-cost activities when useful for staying within budget.
- Do not claim live availability.
- Do not claim live prices.
- Activity costs must be estimates.
- Do not invent booking links.
- Hotel pricing is already handled separately.
- The itinerary should focus on activities, food, sightseeing, experiences,
  local exploration and transportation.
- Consider arrival and departure days realistically.
- If the destination is known, use well-known attractions and neighborhoods
  that are genuinely associated with that destination.
- Never create obviously fictional attractions.

Return ONLY valid JSON.

Use exactly this structure:

{
  "title": "Trip title",
  "overview": "Short explanation of the itinerary strategy.",
  "days": [
    {
      "day": 1,
      "title": "Day title",
      "summary": "Short summary of this day's plan.",
      "activities": [
        {
          "title": "Activity name",
          "description": "What the traveler will do.",
          "location": "Location or area",
          "startTime": "09:00",
          "endTime": "11:00",
          "estimatedCostPerPerson": 0,
          "category": "Sightseeing"
        }
      ],
      "estimatedDailyCostPerPerson": 0
    }
  ],
  "estimatedActivityCost": 0,
  "estimatedTransportCost": 0,
  "estimatedFoodCost": 0,
  "estimatedMiscellaneousCost": 0,
  "estimatedTotalWithoutHotel": 0,
  "budgetAdvice": "Advice for staying within the total budget."
}

Rules:

- Return exactly ${days} days.
- Every day must contain at least 2 activities.
- Normally use 2 to 5 activities per day.
- Use realistic time ranges.
- Times must use 24-hour HH:MM format.
- estimatedCostPerPerson must be in Indian rupees.
- Use 0 for genuinely free activities.
- estimatedDailyCostPerPerson should approximately equal the activity costs
  for that day plus reasonable local transport/other activity expenses.
- Keep the complete non-hotel portion of the trip appropriate for a total
  budget of ₹${budget}.
- Do not include the hotel price in estimatedTotalWithoutHotel.
- Do not invent exact current prices.
- Clearly treat all costs as estimates.
- Make the itinerary feel personalized to these interests:
  ${interests.join(", ")}
- The selected hotel is the starting point for each day where practical.
- Include a sensible mix of major attractions and local experiences.
- Avoid repeating the same type of activity every day.
`;

    try {
      const itinerary = await getCachedAIResult(
        stableRequestKey("itinerary", {
          userId,
          destination,
          country,
          days,
          people,
          budget,
          interests: [...interests].sort(),
          selectedArea,
          selectedHotel,
        }),
        () => generateGeminiJson<unknown>(prompt, 0.5)
      );

      return NextResponse.json({
        success: true,
        source: "gemini",
        itinerary,
      });
    } catch (error) {
      if (
        error instanceof AIServiceError &&
        [
          "GEMINI_QUOTA_EXCEEDED",
          "GEMINI_RATE_LIMITED",
          "AI_UNAVAILABLE",
          "AI_TIMEOUT",
        ].includes(error.code)
      ) {
        console.warn(
          `Gemini unavailable (${error.code}). Using Supabase itinerary fallback.`
        );

        const fallbackItinerary = buildFallbackItinerary({
          destination,
          days,
          people,
          budget,
          interests,
          selectedArea,
          selectedHotel,
          places,
        });

        return NextResponse.json({
          success: true,
          source: "supabase_fallback",
          itinerary: fallbackItinerary,
          notice:
            "AI planning is temporarily unavailable, so SafarNama Holidays built this itinerary from destination data already available in the app.",
        });
      }

      throw error;
    }
  } catch (error) {
    if (error instanceof AIServiceError) {
      return NextResponse.json(
        {
          success: false,
          errorCode: error.code,
          error: error.message,
        },
        { status: error.status }
      );
    }

    console.error("SafarNama Holidays itinerary route failed.", error);

    return NextResponse.json(
      {
        success: false,
        errorCode: "AI_UNAVAILABLE",
        error: "SafarNama Holidays could not generate your itinerary right now. Please try again.",
      },
      { status: 503 }
    );
  }
}