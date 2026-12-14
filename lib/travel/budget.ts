export type FoodPlan = {
  name: string;
  dailyPerPerson: number;
};

export type TransportPlan = {
  name: string;
  dailyGroup: number;
};

export type ActivitySelection = {
  id: string;
  title: string;
  costPerPerson: number;
  selected: boolean;
};

export type BudgetInput = {
  days: number;
  people: number;
  hotelNightlyPrice: number;
  hotelNights: number;
  foodDailyPerPerson: number;
  transportDailyGroup: number;
  activities: ActivitySelection[];
  miscellaneous: number;
  budget: number;
};

export type BudgetBreakdown = {
  hotel: number;
  food: number;
  transport: number;
  activities: number;
  miscellaneous: number;
  total: number;
  remaining: number;
  percentageUsed: number;
  status: "within_budget" | "over_budget";
};

function safeNumber(value: number) {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }

  return value;
}

export function calculateTripBudget(
  input: BudgetInput
): BudgetBreakdown {
  const days = Math.max(1, Math.floor(safeNumber(input.days)));
  const people = Math.max(1, Math.floor(safeNumber(input.people)));

  const hotelNightlyPrice = safeNumber(input.hotelNightlyPrice);
  const hotelNights = Math.max(
    0,
    Math.floor(safeNumber(input.hotelNights))
  );

  const foodDailyPerPerson = safeNumber(input.foodDailyPerPerson);
  const transportDailyGroup = safeNumber(input.transportDailyGroup);
  const miscellaneous = safeNumber(input.miscellaneous);
  const budget = safeNumber(input.budget);

  const hotel = hotelNightlyPrice * hotelNights;

  const food =
    foodDailyPerPerson *
    people *
    days;

  const transport =
    transportDailyGroup *
    days;

  const activities = input.activities
    .filter((activity) => activity.selected)
    .reduce((total, activity) => {
      return (
        total +
        safeNumber(activity.costPerPerson) * people
      );
    }, 0);

  const total =
    hotel +
    food +
    transport +
    activities +
    miscellaneous;

  const remaining = budget - total;

  const percentageUsed =
    budget > 0
      ? Math.round((total / budget) * 100)
      : 0;

  return {
    hotel,
    food,
    transport,
    activities,
    miscellaneous,
    total,
    remaining,
    percentageUsed,
    status:
      total <= budget
        ? "within_budget"
        : "over_budget",
  };
}