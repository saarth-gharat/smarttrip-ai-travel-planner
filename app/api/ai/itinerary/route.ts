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

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        {
          errorCode: "UNAUTHORIZED",
          error: "Please log in before generating an AI itinerary.",
        },
        { status: 401 }
      );
    }

    const body = (await request.json()) as ItineraryRequest;

    const destination = body.destination?.trim();
    const country = body.country?.trim() || "";
    const days = Number(body.days);
    const people = Number(body.people);
    const budget = Number(body.budget);
    const interests = Array.isArray(body.interests)
      ? body.interests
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

    const prompt = `
You are Travelora's AI itinerary engine.

Create a practical day-by-day travel itinerary based on the user's
destination, selected area, selected hotel, interests, number of travelers,
trip length and total budget.

TRIP INFORMATION:

Destination: ${destination}
Country: ${country || "Unknown"}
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

    const itinerary = await getCachedAIResult(
      stableRequestKey("itinerary", {
        userId: user.id,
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
      itinerary,
    });
  } catch (error) {
    if (error instanceof AIServiceError) {
      return NextResponse.json(
        { success: false, errorCode: error.code, error: error.message },
        { status: error.status }
      );
    }

    console.error("Travelora itinerary route failed.", error);

    return NextResponse.json(
      {
        success: false,
        errorCode: "AI_UNAVAILABLE",
        error: "AI planning is temporarily unavailable. Please try again later.",
      },
      { status: 503 }
    );
  }
}
