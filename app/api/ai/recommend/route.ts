import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  AIServiceError,
  generateGeminiJson,
  getCachedAIResult,
  stableRequestKey,
} from "@/lib/ai/gemini";

type RecommendationRequest = {
  destination: string;
  country?: string;
  days: number;
  people: number;
  budget: number;
  interests: string[];
};

type Place = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  rating: number | null;
  estimated_cost: number | null;
};

type AreaRecommendation = {
  name: string;
  description: string;
  whyRecommended: string;
  estimatedDailySpendPerPerson: number;
  score: number;
};

type HotelRecommendation = {
  name: string;
  area: string;
  description: string;
  estimatedNightlyPrice: number;
  estimatedTotalStay: number;
  rating: number;
  score: number;
  budgetFit: string;
};

type RecommendationResult = {
  summary: string;
  recommendedAreas: AreaRecommendation[];
  recommendedHotels: HotelRecommendation[];
  estimatedExpenses: {
    hotel: number;
    food: number;
    transport: number;
    activities: number;
    miscellaneous: number;
    total: number;
  };
  bestArea: string;
  bestHotel: string;
  budgetStatus: "within_budget" | "close_to_budget" | "over_budget";
  budgetRemaining: number;
  recommendationReason: string;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function roundMoney(value: number) {
  return Math.max(0, Math.round(value));
}

function normalizeInterest(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function placeMatchesInterest(place: Place, interests: string[]) {
  const text = normalizeInterest(
    `${place.name} ${place.category ?? ""} ${place.description ?? ""}`
  );

  return interests.some((interest) => {
    const normalizedInterest = normalizeInterest(interest);

    if (!normalizedInterest) {
      return false;
    }

    return (
      text.includes(normalizedInterest) ||
      normalizedInterest
        .split(" ")
        .filter(Boolean)
        .some((word) => word.length >= 4 && text.includes(word))
    );
  });
}

function calculateBudgetStatus(total: number, budget: number) {
  if (total <= budget) {
    return "within_budget" as const;
  }

  if (total <= budget * 1.1) {
    return "close_to_budget" as const;
  }

  return "over_budget" as const;
}

function buildFallbackRecommendation({
  destination,
  days,
  people,
  budget,
  interests,
  places,
}: {
  destination: string;
  days: number;
  people: number;
  budget: number;
  interests: string[];
  places: Place[];
}): RecommendationResult {
  const nights = Math.max(days - 1, 1);

  const sortedPlaces = [...places].sort((a, b) => {
    const aInterest = placeMatchesInterest(a, interests) ? 1 : 0;
    const bInterest = placeMatchesInterest(b, interests) ? 1 : 0;

    if (aInterest !== bInterest) {
      return bInterest - aInterest;
    }

    return Number(b.rating ?? 0) - Number(a.rating ?? 0);
  });

  const topPlaces = sortedPlaces.slice(0, 6);

  const categoryCounts = new Map<string, number>();

  for (const place of places) {
    const category = place.category?.trim();

    if (!category) {
      continue;
    }

    categoryCounts.set(
      category,
      (categoryCounts.get(category) ?? 0) + 1
    );
  }

  const topCategories = [...categoryCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([category]) => category)
    .slice(0, 3);

  while (topCategories.length < 3) {
    const defaults = ["Landmarks", "Experiences", "Local highlights"];

    for (const fallback of defaults) {
      if (
        topCategories.length < 3 &&
        !topCategories.includes(fallback)
      ) {
        topCategories.push(fallback);
      }
    }
  }

  const dailyBudgetPerPerson =
    budget / Math.max(days * people, 1);

  const estimatedDailySpend = roundMoney(
    dailyBudgetPerPerson
  );

  const bestPlaceNames = topPlaces
    .slice(0, 3)
    .map((place) => place.name);

  const areas: AreaRecommendation[] = [
    {
      name: `Central ${destination}`,
      description:
        topPlaces.length > 0
          ? `A practical base for reaching ${bestPlaceNames.slice(0, 2).join(
              " and "
            )}.`
          : `A central planning base for exploring ${destination}.`,
      whyRecommended:
        interests.length > 0
          ? `Balances your ${interests.slice(0, 2).join(
              " and "
            )} interests with convenient access to major attractions.`
          : "Provides a balanced base for exploring the destination.",
      estimatedDailySpendPerPerson: estimatedDailySpend,
      score: 90,
    },
    {
      name: `${destination} Attractions Area`,
      description:
        topPlaces.length > 0
          ? `Designed around popular places such as ${bestPlaceNames
              .slice(0, 3)
              .join(", ")}.`
          : `A planning zone focused on the destination's major attractions.`,
      whyRecommended:
        "Suitable when you want to spend more of the trip visiting major attractions and experiences.",
      estimatedDailySpendPerPerson: roundMoney(
        dailyBudgetPerPerson * 1.05
      ),
      score: 85,
    },
    {
      name: `${destination} Leisure Area`,
      description:
        "A more relaxed option for balancing sightseeing, food, local experiences and downtime.",
      whyRecommended:
        "Useful for travelers who want a less intensive itinerary while keeping spending controlled.",
      estimatedDailySpendPerPerson: roundMoney(
        dailyBudgetPerPerson * 0.95
      ),
      score: 80,
    },
  ];

  const hotelBudgetTotal = Math.max(
    budget * 0.32,
    people <= 2 ? budget * 0.28 : budget * 0.35
  );

  const baseNightly = Math.max(
    800,
    hotelBudgetTotal / nights
  );

  const hotelPrices = [
    roundMoney(baseNightly * 0.75),
    roundMoney(baseNightly),
    roundMoney(baseNightly * 1.3),
  ];

  const hotelNames = [
    `SafarNama Holidays Budget Stay — ${destination}`,
    `SafarNama Holidays Comfort Stay — ${destination}`,
    `SafarNama Holidays Premium Stay — ${destination}`,
  ];

  const hotelAreas = [
    areas[0].name,
    areas[1].name,
    areas[2].name,
  ];

  const hotelRatings = [4.1, 4.4, 4.7];
  const hotelScores = [82, 88, 91];

  const hotels: HotelRecommendation[] = hotelNames.map(
    (name, index) => {
      const nightly = hotelPrices[index];
      const totalStay = roundMoney(nightly * nights);

      const budgetFit =
        totalStay <= budget * 0.25
          ? "excellent"
          : totalStay <= budget * 0.35
            ? "good"
            : totalStay <= budget * 0.45
              ? "moderate"
              : "tight";

      return {
        name,
        area: hotelAreas[index],
        description:
          "SafarNama Holidays planning estimate based on your trip budget. This is not a live hotel listing or live booking price.",
        estimatedNightlyPrice: nightly,
        estimatedTotalStay: totalStay,
        rating: hotelRatings[index],
        score: hotelScores[index],
        budgetFit,
      };
    }
  );

  const bestHotel = hotels[0];
  const hotelExpense = bestHotel.estimatedTotalStay;

  const foodPerPersonPerDay = clamp(
    dailyBudgetPerPerson * 0.22,
    250,
    1200
  );

  const food = roundMoney(
    foodPerPersonPerDay * people * days
  );

  const transportPerDay = clamp(
    dailyBudgetPerPerson * 0.12 * people,
    300,
    2500
  );

  const transport = roundMoney(
    transportPerDay * days
  );

  const activityCostPerPersonPerDay = clamp(
    dailyBudgetPerPerson * 0.12,
    150,
    1200
  );

  const activities = roundMoney(
    activityCostPerPersonPerDay * people * days
  );

  const miscellaneous = roundMoney(
    Math.max(budget * 0.05, 500)
  );

  const total = roundMoney(
    hotelExpense +
      food +
      transport +
      activities +
      miscellaneous
  );

  const budgetStatus = calculateBudgetStatus(
    total,
    budget
  );

  const budgetRemaining = roundMoney(
    budget - total
  );

  const placeSummary =
    topPlaces.length > 0
      ? `The current SafarNama Holidays database contains ${places.length} places for ${destination}. The fallback prioritizes ${
          topPlaces.slice(0, 3).map((place) => place.name).join(", ")
        }.`
      : `SafarNama Holidays currently has limited place data for ${destination}, so the fallback uses conservative planning estimates.`;

  const summary =
    budgetStatus === "within_budget"
      ? `SafarNama Holidays created a budget-conscious ${days}-day plan for ${people} traveler${
          people === 1 ? "" : "s"
        } in ${destination}. ${placeSummary}`
      : `SafarNama Holidays created a planning estimate for ${destination}, but the current assumptions are above the requested budget. ${placeSummary}`;

  return {
    summary,
    recommendedAreas: areas,
    recommendedHotels: hotels,
    estimatedExpenses: {
      hotel: hotelExpense,
      food,
      transport,
      activities,
      miscellaneous,
      total,
    },
    bestArea: areas[0].name,
    bestHotel: bestHotel.name,
    budgetStatus,
    budgetRemaining,
    recommendationReason:
      `The fallback recommendation prioritizes your ${
        interests.join(", ")
      } interests, trip length, group size and total budget. Hotel names and prices in this fallback are planning estimates only because SafarNama Holidays does not currently have a hotel database or live hotel-price connection. ${
        topPlaces.length > 0
          ? `Actual places from SafarNama Holidays's destination database are used as the activity foundation.`
          : ""
      }`,
  };
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "UNAUTHORIZED",
          error: "Please log in before generating an AI trip plan.",
        },
        { status: 401 }
      );
    }

    const body = (await request.json()) as RecommendationRequest;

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

    if (!destination) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "INVALID_REQUEST",
          error: "Destination is required.",
        },
        { status: 400 }
      );
    }

    if (!Number.isInteger(days) || days < 1 || days > 60) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "INVALID_REQUEST",
          error: "Days must be between 1 and 60.",
        },
        { status: 400 }
      );
    }

    if (!Number.isInteger(people) || people < 1 || people > 50) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "INVALID_REQUEST",
          error: "Number of people must be between 1 and 50.",
        },
        { status: 400 }
      );
    }

    if (!Number.isFinite(budget) || budget <= 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "INVALID_REQUEST",
          error: "Budget must be greater than 0.",
        },
        { status: 400 }
      );
    }

    if (interests.length === 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode: "INVALID_REQUEST",
          error: "At least one interest is required.",
        },
        { status: 400 }
      );
    }

    const { data: destinationRow } = await supabase
      .from("destinations")
      .select("id, name, country")
      .ilike("name", destination)
      .maybeSingle();

    let places: Place[] = [];

    if (destinationRow?.id) {
      const { data: placesData, error: placesError } =
        await supabase
          .from("places")
          .select(
            "id, name, category, description, rating, estimated_cost"
          )
          .eq("destination_id", destinationRow.id)
          .order("rating", { ascending: false });

      if (placesError) {
        console.error(
          "Failed to load destination places:",
          placesError
        );
      }

      places = (placesData ?? []) as Place[];
    }

    const fallbackRecommendation = buildFallbackRecommendation({
      destination,
      days,
      people,
      budget,
      interests,
      places,
    });

    const prompt = `
You are SafarNama Holidays's AI travel decision engine.

Analyze the user's travel requirements and recommend the best travel strategy.

IMPORTANT:
- Do not claim that you have live hotel prices.
- Do not claim that hotel availability is live.
- Do not claim that ratings are verified current ratings.
- Hotel prices and ratings must be presented as estimates.
- Do not invent booking links.
- Optimize the trip around the user's total budget.
- Consider the number of travelers, trip duration, and interests.
- Prefer practical recommendations over generic tourist advice.
- Explain why each recommendation is suitable.

USER TRIP:

Destination: ${destination}
Country: ${country || "Unknown"}
Days: ${days}
People: ${people}
Total budget: ₹${budget}
Interests: ${interests.join(", ")}

TRAVELO​RA DATABASE PLACES:

${places
  .slice(0, 20)
  .map(
    (place) =>
      `- ${place.name} | ${place.category ?? "Experience"} | rating ${
        place.rating ?? "N/A"
      } | estimated cost ₹${place.estimated_cost ?? 0}`
  )
  .join("\n")}

Return ONLY valid JSON.

Use exactly this structure:

{
  "summary": "Short explanation of the recommended trip strategy.",
  "recommendedAreas": [
    {
      "name": "Area name",
      "description": "Why this area is suitable.",
      "whyRecommended": "Specific reason based on interests and budget.",
      "estimatedDailySpendPerPerson": 0,
      "score": 0
    }
  ],
  "recommendedHotels": [
    {
      "name": "Hotel recommendation name",
      "area": "Area name",
      "description": "Why this hotel is suitable.",
      "estimatedNightlyPrice": 0,
      "estimatedTotalStay": 0,
      "rating": 0,
      "score": 0,
      "budgetFit": "excellent"
    }
  ],
  "estimatedExpenses": {
    "hotel": 0,
    "food": 0,
    "transport": 0,
    "activities": 0,
    "miscellaneous": 0,
    "total": 0
  },
  "bestArea": "Best area name",
  "bestHotel": "Best hotel recommendation name",
  "budgetStatus": "within_budget",
  "budgetRemaining": 0,
  "recommendationReason": "Detailed explanation of why this combination is best."
}

Rules:
- Return exactly 3 recommended areas.
- Return exactly 3 hotel recommendations.
- Scores must be between 0 and 100.
- Ratings must be between 1 and 5.
- Hotel prices must be in Indian rupees.
- estimatedTotalStay represents the complete hotel stay.
- estimatedExpenses must be realistic for ${people} people for ${days} days.
- The estimated total must approximately equal:
  hotel + food + transport + activities + miscellaneous.
- Try to keep the total within the user's ₹${budget} budget.
- If the budget is too low, explain that clearly.
- budgetStatus must be one of:
  "within_budget",
  "close_to_budget",
  "over_budget".
`;

    try {
      const recommendation = await getCachedAIResult(
        stableRequestKey("recommendation", {
          userId: user.id,
          destination,
          country,
          days,
          people,
          budget,
          interests: [...interests].sort(),
        }),
        () =>
          generateGeminiJson<RecommendationResult>(
            prompt,
            0.4
          )
      );

      return NextResponse.json({
        success: true,
        source: "gemini",
        recommendation,
      });
    } catch (error) {
      if (
        error instanceof AIServiceError &&
        (
          error.code === "GEMINI_QUOTA_EXCEEDED" ||
          error.code === "GEMINI_RATE_LIMITED" ||
          error.code === "AI_UNAVAILABLE" ||
          error.code === "AI_TIMEOUT"
        )
      ) {
        console.warn(
          `Gemini unavailable for recommendation. Using Supabase fallback. Code: ${error.code}`
        );

        return NextResponse.json({
          success: true,
          source: "supabase_fallback",
          recommendation: fallbackRecommendation,
          notice:
            "Gemini is temporarily unavailable. SafarNama Holidays generated this recommendation from its destination database and budget rules instead.",
        });
      }

      throw error;
    }
  } catch (error) {
    console.error(
      "SafarNama Holidays recommendation route failed.",
      error
    );

    return NextResponse.json(
      {
        success: false,
        errorCode: "AI_UNAVAILABLE",
        error: "SafarNama Holidays could not generate your recommendations right now. Please try again.",
      },
      { status: 503 }
    );
  }
}