import unicodedata
from datetime import date
from typing import Annotated

import httpx2 as httpx
from pydantic import AfterValidator, BaseModel, Field, ValidationError

from app.tools.base import Arguments, Tool, ToolContext, ToolError

# Free without a key. These are the only two addresses that a tool may contact.
PLACES_URL = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
FORECAST_DAYS = 7

# Open-Meteo's own list has numbers for each kind of weather.
CONDITIONS = {
    **{0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy"},
    **{45: "fog", 48: "freezing fog"},
    **{51: "light drizzle", 53: "drizzle", 55: "heavy drizzle"},
    **{56: "light freezing drizzle", 57: "freezing drizzle"},
    **{61: "light rain", 63: "rain", 65: "heavy rain"},
    **{66: "light freezing rain", 67: "freezing rain"},
    **{71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains"},
    **{80: "light showers", 81: "showers", 82: "heavy showers"},
    **{85: "light snow showers", 86: "heavy snow showers"},
    **{95: "thunderstorm", 96: "thunderstorm with hail", 99: "heavy hailstorm"},
}
# Names that people use, and Open-Meteo's codes for the same countries.
COUNTRY_CODES = {"usa": "us", "u.s.": "us", "america": "us", "uk": "gb", "uae": "ae"}


def only_a_place(text: str) -> str:
    """This text leaves the computer, so it may be a short name and nothing more."""
    text = " ".join(text.split())
    is_name = all(
        letter in " .,'’-()" or unicodedata.category(letter)[0] in "LM" for letter in text
    )
    if not text or not is_name or len(text.split()) > 6:
        raise ValueError("give only the name of a place, such as Paris, France")
    return text


class WeatherArguments(Arguments):
    place: Annotated[
        str,
        AfterValidator(only_a_place),
        Field(
            max_length=60,
            description="A city. Add the country or state only if it is known: "
            "Paris, France",
        ),
    ]


class Place(BaseModel):
    name: str
    latitude: float
    longitude: float
    country: str = ""
    country_code: str = ""
    admin1: str = ""  # A state, province or region.

    def is_in(self, region: str) -> bool:
        region = COUNTRY_CODES.get(region.casefold(), region.casefold())
        names = (self.country, self.country_code, self.admin1)
        return region in {name.casefold() for name in names}

    def full_name(self) -> str:
        parts = (self.name, self.admin1, self.country)
        return ", ".join(part[:60] for part in parts if part)


class Places(BaseModel):
    results: list[Place] = []


class CurrentWeather(BaseModel):
    time: str
    temperature_2m: float
    apparent_temperature: float
    precipitation: float
    weather_code: int
    wind_speed_10m: float


class DailyWeather(BaseModel):
    time: list[date]
    weather_code: list[int | None]
    temperature_2m_min: list[float | None]
    temperature_2m_max: list[float | None]
    precipitation_probability_max: list[int | None]


class Forecast(BaseModel):
    current: CurrentWeather
    daily: DailyWeather


class Weather(Tool[WeatherArguments]):
    name = "weather"
    description = (
        "Gives the weather now and the forecast for the next 7 days in one place. "
        "Sends the name of the place to Open-Meteo. "
        "If the user names no place, do not guess: ask which place they mean."
    )
    arguments = WeatherArguments
    works_after_reading = False

    def __init__(self, http: httpx.AsyncClient) -> None:
        self._http = http

    def describe(self, arguments: WeatherArguments) -> str:
        return arguments.place

    async def run(
        self, arguments: WeatherArguments, context: ToolContext
    ) -> dict[str, object]:
        try:
            place = await self._find(arguments.place)
            forecast = await self._forecast(place)
        except (httpx.HTTPError, ValidationError, ValueError) as error:
            raise ToolError("The weather service cannot be reached now.") from error

        now, daily = forecast.current, forecast.daily
        days = zip(
            daily.time,
            daily.weather_code,
            daily.temperature_2m_min,
            daily.temperature_2m_max,
            daily.precipitation_probability_max,
            strict=True,
        )
        return {
            "place": place.full_name(),
            "units": "°C, km/h, mm",
            "now": {
                "local_time": now.time[:16],
                "weather": condition(now.weather_code),
                "temperature": now.temperature_2m,
                "feels_like": now.apparent_temperature,
                "precipitation": now.precipitation,
                "wind": now.wind_speed_10m,
            },
            # The dates are those of the place itself. The first one is today there.
            "days": [
                f"{label(number, day)}: {condition(code)}, {low} to {high} °C, "
                f"rain chance {rain}%"
                for number, (day, code, low, high, rain) in enumerate(days)
            ],
        }

    async def _find(self, text: str) -> Place:
        name, _, region = (part.strip() for part in text.partition(","))
        response = await self._http.get(PLACES_URL, params={"name": name, "count": 10})
        response.raise_for_status()
        found = Places.model_validate_json(response.content).results
        if not found:
            raise ToolError(f"There is no place called {name}. Check the spelling.")
        if not region:
            return found[0]  # The largest one comes first.
        for place in found:
            if place.is_in(region):
                return place
        others = "; ".join(place.full_name() for place in found[:4])
        raise ToolError(f"No {name} was found in {region}. Known places: {others}.")

    async def _forecast(self, place: Place) -> Forecast:
        now = CurrentWeather.model_fields.keys() - {"time"}
        daily = DailyWeather.model_fields.keys() - {"time"}
        response = await self._http.get(
            FORECAST_URL,
            params={
                "latitude": place.latitude,
                "longitude": place.longitude,
                "current": ",".join(sorted(now)),
                "daily": ",".join(sorted(daily)),
                "forecast_days": FORECAST_DAYS,
                "timezone": "auto",
            },
        )
        response.raise_for_status()
        return Forecast.model_validate_json(response.content)


def condition(code: int | None) -> str:
    return CONDITIONS.get(code, "unknown") if code is not None else "unknown"


def label(number: int, day: date) -> str:
    """Small models count days badly, so say which one is today and tomorrow."""
    word = {0: "today, ", 1: "tomorrow, "}.get(number, "")
    return f"{word}{day:%A} {day.isoformat()}"
