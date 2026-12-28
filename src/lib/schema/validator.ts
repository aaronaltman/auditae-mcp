// Schema.org JSON-LD validator for the types AuditAE's schema tools
// generate and the WP plugin writes. Deterministic: no network calls,
// no LLM tokens. validate_schema (MCP + AEBOT), generate_schema and the
// public /schema-generator page all run it.
//
// What it checks:
//   - @context is schema.org (http or https, with or without the
//     trailing slash, or inside an array / {"@vocab"} object).
//   - @type is a type it knows. A case or spelling slip ("organization")
//     gets a "did you mean" hint and validation carries on with the
//     corrected type. @type arrays use the first known type; subtypes
//     (NewsArticle, Corporation, Plumber, WebApplication…) use their
//     parent's rules.
//   - Every node of a @graph, and the nested items engines read:
//     FAQPage Question/acceptedAnswer, BreadcrumbList ListItem, HowTo
//     steps, offers, ratings, reviews, addresses, contact points,
//     authors and publishers. Issues carry a property path such as
//     mainEntity[0].acceptedAnswer.text.
//   - Value shapes: absolute http(s) URLs with a real domain (no
//     relative paths or @handles), ISO 8601 dates and durations,
//     ItemAvailability / OfferItemCondition values, ISO 4217 currency
//     codes, plain-number prices.
//   - Property names: a likely misspelling ("adress") is a warning; any
//     other property it doesn't know for the type is an info note.
//
// "Required" means required by Google's rich-result guides or by
// AuditAE, and each message says which: schema.org itself makes nothing
// required. Passing here doesn't guarantee Google shows a rich result.

// The core eight: what the public generator form covers.
export type SupportedSchemaType =
  | "Article"
  | "BlogPosting"
  | "HowTo"
  | "FAQPage"
  | "Product"
  | "Organization"
  | "BreadcrumbList"
  | "WebSite"

// Every type validate_schema accepts as a top-level node: the core eight,
// the types AuditAE's fix plans recommend (SoftwareApplication, Service,
// LocalBusiness), and the page/person nodes SEO plugins put in a @graph.
export type ValidatedSchemaType =
  | SupportedSchemaType
  | "SoftwareApplication"
  | "Service"
  | "LocalBusiness"
  | "WebPage"
  | "Person"

const TOP_LEVEL_TYPES: ValidatedSchemaType[] = [
  "Article",
  "BlogPosting",
  "HowTo",
  "FAQPage",
  "Product",
  "Organization",
  "BreadcrumbList",
  "WebSite",
  "SoftwareApplication",
  "Service",
  "LocalBusiness",
  "WebPage",
  "Person",
]

type Kind =
  | "text"
  | "url"
  | "urlList"
  | "date"
  | "duration"
  | "price"
  | "currency"
  | "integer"
  | "number"
  | "availability"
  | "itemCondition"

// Where a nested object is expected (e.g. FAQPage.mainEntity → Question).
type Slot = {
  // Expected @type values. The first is assumed when @type is missing.
  types: string[]
  // A missing or different @type is an error rather than a warning.
  typeRequired?: boolean
  // Don't warn when @type is missing (e.g. an image object).
  quiet?: boolean
  // A plain string instead of an object: true = fine, a string = the
  // warning to give, unset = error.
  stringOk?: true | string
}

type Recommendation = { props: string[]; why: string; onlyUnder?: string[] }

type Spec = {
  // "entity" types stand alone (a nested one only needs a name); "part"
  // types only make sense inside another node (Question, Offer…).
  kind: "entity" | "part"
  // Property → why it's required (and by whom).
  required?: Record<string, string>
  // At least one property of each group must be set.
  anyOf?: Array<{ props: string[]; why: string; topOnly?: boolean; onlyUnder?: string[] }>
  // Optional properties worth adding, with the reason for each.
  recommended?: Recommendation[]
  slots?: Record<string, Slot>
  known: Set<string>
}

const words = (s: string): string[] => s.trim().split(/\s+/)
const set = (...lists: string[][]): Set<string> => new Set(lists.flat())

const THING = words(
  "name description url image sameAs alternateName disambiguatingDescription identifier mainEntityOfPage potentialAction subjectOf additionalType",
)
const CREATIVE_WORK = [
  ...THING,
  ...words(
    "about abstract accessMode accessibilityFeature accessibilitySummary accountablePerson aggregateRating alternativeHeadline associatedMedia audience audio author award character citation comment commentCount conditionsOfAccess contentLocation contentRating contributor copyrightHolder copyrightNotice copyrightYear correction countryOfOrigin creativeWorkStatus creator creditText dateCreated dateModified datePublished discussionUrl editor educationalLevel encoding encodingFormat expires funder funding genre hasPart headline inLanguage interactionStatistic isAccessibleForFree isBasedOn isFamilyFriendly isPartOf keywords learningResourceType license locationCreated mainEntity maintainer material mentions offers position producer provider publication publisher publisherImprint publishingPrinciples recordedAt releasedEvent review schemaVersion sdDatePublished sdLicense sdPublisher size sourceOrganization spatialCoverage speakable sponsor teaches temporalCoverage text thumbnail thumbnailUrl timeRequired translator typicalAgeRange usageInfo version video",
  ),
]
const ARTICLE = set(CREATIVE_WORK, words("articleBody articleSection backstory dateline pageEnd pageStart pagination wordCount"))
const WEBPAGE = set(
  CREATIVE_WORK,
  words("breadcrumb lastReviewed mainContentOfPage primaryImageOfPage relatedLink reviewedBy significantLink specialty"),
)
const ORG_PROPS = [
  ...THING,
  ...words(
    "actionableFeedbackPolicy address agentInteractionStatistic aggregateRating alumni areaServed award awards brand contactPoint contactPoints correctionsPolicy department dissolutionDate diversityPolicy diversityStaffingReport duns email employee employees ethicsPolicy event events faxNumber founder founders foundingDate foundingLocation funder funding globalLocationNumber hasCredential hasMerchantReturnPolicy hasMemberProgram hasOfferCatalog hasPOS hasShippingService interactionStatistic isicV4 iso6523Code keywords knowsAbout knowsLanguage legalName leiCode location logo makesOffer masthead member memberOf members missionCoveragePrioritiesPolicy naics noBylinesPolicy nonprofitStatus numberOfEmployees ownershipFundingInfo owns parentOrganization publishingPrinciples review reviews seeks serviceArea slogan sponsor subOrganization taxID telephone unnamedSourcesPolicy vatID verificationFactCheckingPolicy",
  ),
]
const LOCAL_PROPS = [
  ...ORG_PROPS,
  ...words(
    "acceptsReservations additionalProperty amenityFeature branchCode branchOf checkinTime checkoutTime containedInPlace containsPlace currenciesAccepted geo geoContains geoCoveredBy geoCovers geoWithin hasDriveThroughService hasMap hasMenu isAccessibleForFree latitude longitude map maximumAttendeeCapacity menu openingHours openingHoursSpecification paymentAccepted photo photos priceRange publicAccess servesCuisine smokingAllowed specialOpeningHoursSpecification starRating tourBookingPage",
  ),
]
const OFFER_PROPS = [
  ...THING,
  ...words(
    "acceptedPaymentMethod addOn advanceBookingRequirement aggregateRating areaServed asin availability availabilityEnds availabilityStarts availableAtOrFrom availableDeliveryMethod businessFunction category checkoutPageURLTemplate deliveryLeadTime eligibleCustomerType eligibleDuration eligibleQuantity eligibleRegion eligibleTransactionVolume gtin gtin12 gtin13 gtin14 gtin8 hasAdultConsideration hasMeasurement hasMerchantReturnPolicy includesObject ineligibleRegion inventoryLevel isFamilyFriendly itemCondition itemOffered leaseLength mobileUrl mpn offeredBy price priceCurrency priceSpecification priceValidUntil review seller serialNumber shippingDetails sku validFrom validThrough warranty",
  ),
]
const RATING_PROPS = words("name description url author bestRating ratingExplanation ratingValue reviewAspect worstRating")
const CONTACT_POINT_PROPS = [
  ...THING,
  ...words("areaServed availableLanguage contactOption contactType email faxNumber hoursAvailable productSupported telephone"),
]
const LIST_PARTS = words("itemListElement itemListOrder numberOfItems item nextItem previousItem position")

const ARTICLE_REQUIRED = {
  headline:
    "AuditAE requires it: it's the title engines show when they cite the article (Google's Article guide recommends it).",
  author:
    "AuditAE requires it: Google's Article guide recommends an author (a Person or Organization with a name), and engines use it for attribution.",
}
const ARTICLE_RECS: Recommendation[] = [
  { props: ["image"], why: "Google's Article guide recommends it; engines show it next to the citation." },
  { props: ["datePublished"], why: "Google's Article guide recommends it; engines use it to judge freshness." },
  { props: ["dateModified"], why: "Google's Article guide recommends it; a recent dateModified is a freshness signal." },
  {
    props: ["publisher"],
    why: 'ties the article to your brand — use {"@id": "https://your-site/#organization"} to point at your site-wide Organization node.',
  },
  { props: ["mainEntityOfPage"], why: "declares the canonical URL this article is the main content of." },
]

const SPECS: Record<string, Spec> = {
  Article: { kind: "entity", required: ARTICLE_REQUIRED, recommended: ARTICLE_RECS, known: ARTICLE },
  BlogPosting: { kind: "entity", required: ARTICLE_REQUIRED, recommended: ARTICLE_RECS, known: ARTICLE },
  HowTo: {
    kind: "entity",
    required: {
      name: "AuditAE requires it: the title of the task.",
      step: "AuditAE requires it: a HowTo without steps describes nothing.",
    },
    recommended: [
      { props: ["description"], why: "a one-line summary of what the steps achieve, which engines quote." },
      { props: ["totalTime"], why: "an ISO 8601 duration (e.g. PT15M) that answers 'how long does it take'." },
      { props: ["image"], why: "a picture of the finished result." },
    ],
    slots: {
      step: {
        types: ["HowToStep", "HowToSection"],
        typeRequired: true,
        stringOk: 'a plain-text step is valid schema.org, but engines read {"@type": "HowToStep", "text": …} objects more reliably.',
      },
    },
    known: set(CREATIVE_WORK, words("estimatedCost performTime prepTime step steps supply tool totalTime yield")),
  },
  FAQPage: {
    kind: "entity",
    required: { mainEntity: "Google's FAQ guide requires it: the list of Question items." },
    slots: { mainEntity: { types: ["Question"], typeRequired: true } },
    known: WEBPAGE,
  },
  Product: {
    kind: "entity",
    required: { name: "Google's product guide requires it." },
    anyOf: [
      {
        props: ["offers", "review", "aggregateRating"],
        why: "Google's product results require at least one of them; a Product with only a name is ignored.",
        topOnly: true,
      },
    ],
    recommended: [
      { props: ["image"], why: "Google recommends it; product results show it as the thumbnail." },
      { props: ["description"], why: "Google recommends it for product results." },
      { props: ["brand"], why: "names the brand so engines can tie the product to it." },
      {
        props: ["sku", "gtin", "gtin8", "gtin12", "gtin13", "gtin14", "mpn"],
        why: "a SKU, GTIN or MPN lets engines match the listing to the exact product.",
      },
      { props: ["offers"], why: "price and availability let shopping answers quote your listing." },
    ],
    known: set(
      THING,
      words(
        "additionalProperty aggregateRating asin audience award brand category color countryOfAssembly countryOfLastProcessing countryOfOrigin depth funding gtin gtin12 gtin13 gtin14 gtin8 hasAdultConsideration hasCertification hasEnergyConsumptionDetails hasMeasurement hasMerchantReturnPolicy height inProductGroupWithID isAccessoryOrSparePartFor isConsumableFor isFamilyFriendly isRelatedTo isSimilarTo isVariantOf itemCondition keywords logo manufacturer material mobileUrl model mpn negativeNotes nsn offers pattern positiveNotes productID productionDate purchaseDate releaseDate review reviews size sku slogan weight width",
      ),
    ),
  },
  Organization: {
    kind: "entity",
    required: {
      name: "AuditAE requires it (Google's Organization guide recommends it).",
      url: "AuditAE requires it so the entity can be matched to your site (Google's Organization guide recommends it).",
    },
    recommended: [
      { props: ["logo"], why: "Google uses it for the logo shown in results and knowledge panels." },
      {
        props: ["sameAs"],
        why: "links the brand to its Wikidata, LinkedIn, X and other profiles so engines resolve one entity (see discover_brand_entities).",
      },
      { props: ["description"], why: "a one-sentence description engines can quote when they introduce the brand." },
      {
        props: ["contactPoint", "email", "telephone"],
        why: "Google's Organization guide recommends a way to contact you.",
      },
    ],
    known: new Set(ORG_PROPS),
  },
  LocalBusiness: {
    kind: "entity",
    required: {
      name: "Google's local business guide requires it.",
      address: "Google's local business guide requires it: a PostalAddress for the physical location.",
    },
    recommended: [
      { props: ["telephone"], why: "Google's local business guide recommends it." },
      { props: ["url"], why: "Google's local business guide recommends it: the location's own page." },
      { props: ["openingHoursSpecification", "openingHours"], why: "Google's local business guide recommends opening hours." },
      { props: ["geo"], why: "Google's local business guide recommends latitude/longitude." },
      { props: ["image"], why: "Google's local business guide recommends it." },
      { props: ["priceRange"], why: "Google's local business guide recommends it (e.g. $$)." },
    ],
    known: new Set(LOCAL_PROPS),
  },
  BreadcrumbList: {
    kind: "entity",
    required: { itemListElement: "Google's breadcrumb guide requires it: the ListItem trail." },
    slots: { itemListElement: { types: ["ListItem"], typeRequired: true } },
    known: set(THING, words("itemListElement itemListOrder numberOfItems")),
  },
  WebSite: {
    kind: "entity",
    required: {
      name: "Google's site-name guide requires it: the name shown for your site in results.",
      url: "Google's site-name guide requires it: your homepage URL.",
    },
    recommended: [
      {
        props: ["publisher"],
        why: 'points the site at your Organization node ({"@id": "https://your-site/#organization"}) so the site and the brand resolve as one entity.',
      },
    ],
    known: set(CREATIVE_WORK, words("issn")),
  },
  SoftwareApplication: {
    kind: "entity",
    required: { name: "Google's software app guide requires it." },
    recommended: [
      { props: ["applicationCategory"], why: "Google's software app guide recommends it (e.g. BusinessApplication)." },
      { props: ["operatingSystem"], why: "Google's software app guide recommends it (e.g. Web, Windows, iOS)." },
      { props: ["description"], why: "a one-line summary engines can quote." },
    ],
    known: set(
      CREATIVE_WORK,
      words(
        "applicationCategory applicationSubCategory applicationSuite availableOnDevice browserRequirements carrierRequirements countriesNotSupported countriesSupported device downloadUrl featureList fileSize gamePlatform installUrl memoryRequirements operatingSystem permissions processorRequirements releaseNotes screenshot softwareAddOn softwareHelp softwareRequirements softwareVersion storageRequirements supportingData",
      ),
    ),
  },
  Service: {
    kind: "entity",
    required: { name: "AuditAE requires it: what the service is called." },
    recommended: [
      { props: ["provider"], why: 'names who provides it — point at your Organization with {"@id": …}.' },
      { props: ["serviceType"], why: "a short category (e.g. 'Plumbing repair') engines match service queries against." },
      { props: ["areaServed"], why: "where the service is available; matters for local queries." },
      { props: ["description"], why: "a one-line summary engines can quote." },
    ],
    known: set(
      THING,
      words(
        "aggregateRating areaServed audience availableChannel award brand broker category hasCertification hasOfferCatalog hoursAvailable isRelatedTo isSimilarTo logo offers produces provider providerMobility review serviceArea serviceAudience serviceOutput serviceType slogan termsOfService",
      ),
    ),
  },
  WebPage: { kind: "entity", known: WEBPAGE },
  Person: {
    kind: "entity",
    required: { name: "AuditAE requires it: engines need the person's name to attribute them." },
    known: set(
      THING,
      words(
        "additionalName address affiliation alumniOf award birthDate birthPlace brand children colleague contactPoint deathDate deathPlace email familyName faxNumber follows funder funding gender givenName hasCredential hasOccupation height homeLocation honorificPrefix honorificSuffix interactionStatistic jobTitle knows knowsAbout knowsLanguage memberOf nationality owns parent performerIn publishingPrinciples relatedTo seeks sibling sponsor spouse taxID telephone vatID weight workLocation worksFor",
      ),
    ),
  },

  // ── Nested ("part") types ──
  Question: {
    kind: "part",
    required: {
      name: "Google's FAQ guide requires it: the full question text.",
      acceptedAnswer: "Google's FAQ guide requires it: an Answer object with the answer text.",
    },
    known: set(CREATIVE_WORK, words("acceptedAnswer answerCount downvoteCount eduQuestionType parentItem suggestedAnswer upvoteCount")),
  },
  Answer: {
    kind: "part",
    required: { text: "Google's FAQ guide requires it: the full answer text." },
    known: set(CREATIVE_WORK, words("answerExplanation downvoteCount parentItem upvoteCount")),
  },
  ListItem: {
    kind: "part",
    required: {
      position: "Google's breadcrumb guide requires it: 1 for the first crumb, then 2, 3…",
      name: "Google's breadcrumb guide requires it: the crumb's label.",
      item: "Google's breadcrumb guide requires it on every crumb except the last: the crumb's absolute URL.",
    },
    known: set(THING, words("item nextItem position previousItem")),
  },
  HowToStep: {
    kind: "part",
    required: { text: "AuditAE requires it: the instruction itself." },
    slots: { itemListElement: { types: ["HowToDirection", "HowToTip"] } },
    known: set(CREATIVE_WORK, LIST_PARTS),
  },
  HowToSection: {
    kind: "part",
    required: {
      name: "AuditAE requires it: the section's title.",
      itemListElement: "AuditAE requires it: the section's HowToStep items.",
    },
    slots: { itemListElement: { types: ["HowToStep", "HowToDirection", "HowToTip"], typeRequired: true } },
    known: set(CREATIVE_WORK, LIST_PARTS, words("steps")),
  },
  HowToDirection: {
    kind: "part",
    required: { text: "AuditAE requires it: the direction itself." },
    known: set(CREATIVE_WORK, LIST_PARTS),
  },
  HowToTip: {
    kind: "part",
    required: { text: "AuditAE requires it: the tip itself." },
    known: set(CREATIVE_WORK, LIST_PARTS),
  },
  Offer: {
    kind: "part",
    // Google requires the price only where an offer feeds a rich result
    // (products, software, courses); an Offer under a Service or an
    // Organization's makesOffer has no such requirement.
    anyOf: [
      {
        props: ["price", "priceSpecification"],
        why: "Google requires a price on every offer (0 for free).",
        onlyUnder: ["Product", "SoftwareApplication", "MobileApplication", "WebApplication", "VideoGame", "Course"],
      },
    ],
    recommended: [
      {
        props: ["availability"],
        why: "Google recommends it for product offers (e.g. https://schema.org/InStock).",
        onlyUnder: ["Product"],
      },
    ],
    known: new Set(OFFER_PROPS),
  },
  AggregateOffer: {
    kind: "part",
    required: {
      lowPrice: "Google requires it for an AggregateOffer: the lowest price.",
      priceCurrency: "Google requires it: a 3-letter ISO 4217 code such as USD.",
    },
    recommended: [{ props: ["offerCount"], why: "Google recommends it: how many offers are aggregated." }],
    known: set(OFFER_PROPS, words("highPrice lowPrice offerCount offers")),
  },
  AggregateRating: {
    kind: "part",
    required: { ratingValue: "Google requires it: the average rating." },
    anyOf: [{ props: ["ratingCount", "reviewCount"], why: "Google requires ratingCount or reviewCount." }],
    known: set(RATING_PROPS, words("itemReviewed ratingCount reviewCount")),
  },
  Rating: {
    kind: "part",
    required: { ratingValue: "Google requires it: the rating given." },
    known: new Set(RATING_PROPS),
  },
  Review: {
    kind: "part",
    required: {
      author: "Google's review snippet guide requires it: who wrote the review.",
      reviewRating: "Google's review snippet guide requires it: a Rating with ratingValue.",
    },
    known: set(
      CREATIVE_WORK,
      words("associatedClaimReview associatedMediaReview associatedReview itemReviewed negativeNotes positiveNotes reviewAspect reviewBody reviewRating"),
    ),
  },
  PostalAddress: {
    kind: "part",
    recommended: [
      { props: ["streetAddress"], why: "Google's local business guide recommends it.", onlyUnder: ["LocalBusiness"] },
      { props: ["addressLocality"], why: "Google's local business guide recommends it (the city).", onlyUnder: ["LocalBusiness"] },
      { props: ["postalCode"], why: "Google's local business guide recommends it.", onlyUnder: ["LocalBusiness"] },
      { props: ["addressCountry"], why: "Google's local business guide recommends it (e.g. US).", onlyUnder: ["LocalBusiness"] },
    ],
    known: set(
      CONTACT_POINT_PROPS,
      words("addressCountry addressLocality addressRegion extendedAddress postOfficeBoxNumber postalCode streetAddress"),
    ),
  },
  ContactPoint: {
    kind: "part",
    recommended: [
      { props: ["contactType"], why: "says what the contact is for (e.g. customer support, sales)." },
      { props: ["telephone", "email"], why: "a contact point needs a way to reach you." },
    ],
    known: new Set(CONTACT_POINT_PROPS),
  },
  ImageObject: {
    kind: "part",
    anyOf: [{ props: ["url", "contentUrl"], why: "an ImageObject needs the image's URL." }],
    known: set(
      CREATIVE_WORK,
      words("caption contentSize contentUrl embedUrl embeddedTextCaption exifData height representativeOfPage uploadDate width"),
    ),
  },
  Brand: {
    kind: "entity",
    required: { name: "AuditAE requires it: the brand's name." },
    known: set(THING, words("aggregateRating logo review slogan")),
  },
  GeoCoordinates: {
    kind: "part",
    required: {
      latitude: "Google's local business guide needs both latitude and longitude.",
      longitude: "Google's local business guide needs both latitude and longitude.",
    },
    known: set(THING, words("address addressCountry elevation latitude longitude postalCode")),
  },
  OpeningHoursSpecification: {
    kind: "part",
    required: {
      dayOfWeek: "Google needs dayOfWeek, opens and closes for each opening-hours entry.",
      opens: "Google needs dayOfWeek, opens and closes for each opening-hours entry.",
      closes: "Google needs dayOfWeek, opens and closes for each opening-hours entry.",
    },
    known: set(THING, words("closes dayOfWeek opens validFrom validThrough")),
  },
  SearchAction: {
    kind: "part",
    known: set(
      THING,
      words("actionStatus agent endTime error instrument location object participant provider query query-input result startTime target"),
    ),
  },
  EntryPoint: {
    kind: "part",
    known: set(THING, words("actionApplication actionPlatform contentType encodingType httpMethod urlTemplate")),
  },
}

// Subtypes validated with their parent's rules.
const SUBTYPE_OF: Record<string, string> = {}
function subtypes(parent: string, list: string): void {
  for (const t of words(list)) SUBTYPE_OF[t] = parent
}
subtypes(
  "Article",
  "NewsArticle AnalysisNewsArticle AskPublicNewsArticle BackgroundNewsArticle OpinionNewsArticle ReportageNewsArticle ReviewNewsArticle TechArticle APIReference ScholarlyArticle MedicalScholarlyArticle Report SatiricalArticle AdvertiserContentArticle SocialMediaPosting DiscussionForumPosting",
)
subtypes("BlogPosting", "LiveBlogPosting")
subtypes("SoftwareApplication", "WebApplication MobileApplication VideoGame")
subtypes(
  "Organization",
  "Corporation NGO EducationalOrganization CollegeOrUniversity ElementarySchool HighSchool MiddleSchool Preschool School GovernmentOrganization NewsMediaOrganization OnlineBusiness OnlineStore SportsOrganization SportsTeam MedicalOrganization Airline Consortium FundingScheme LibrarySystem PerformingGroup MusicGroup DanceGroup TheaterGroup PoliticalParty Project ResearchProject FundingAgency ResearchOrganization SearchRescueOrganization WorkersUnion Cooperative",
)
subtypes(
  "LocalBusiness",
  "AccountingService AnimalShelter ArchiveOrganization Attorney AutoBodyShop AutoDealer AutoPartsStore AutoRental AutoRepair AutoWash AutomatedTeller AutomotiveBusiness Bakery BankOrCreditUnion BarOrPub BeautySalon BedAndBreakfast BikeStore BookStore BowlingAlley Brewery CafeOrCoffeeShop Campground ChildCare ClothingStore ComputerStore ConvenienceStore Dentist DepartmentStore Distillery DryCleaningOrLaundry Electrician ElectronicsStore EmergencyService EmploymentAgency EntertainmentBusiness ExerciseGym FastFoodRestaurant FinancialService Florist FoodEstablishment FurnitureStore GardenStore GasStation GeneralContractor GolfCourse GovernmentOffice GroceryStore HairSalon HardwareStore HealthAndBeautyBusiness HealthClub HobbyShop HomeAndConstructionBusiness HomeGoodsStore Hospital Hostel Hotel HousePainter HVACBusiness IceCreamShop InsuranceAgency InternetCafe JewelryStore Legislation LegalService Library LiquorStore Locksmith LodgingBusiness MedicalBusiness MedicalClinic MensClothingStore MobilePhoneStore Motel MotorcycleDealer MotorcycleRepair MovieTheater MovingCompany MusicStore NailSalon NightClub Notary OfficeEquipmentStore Optician OutletStore PawnShop PetStore Pharmacy Physician Plumber PostOffice ProfessionalService RadioStation RealEstateAgent RecyclingCenter Resort Restaurant RoofingContractor SelfStorage ShoeStore ShoppingCenter SkiResort SportingGoodsStore SportsActivityLocation SportsClub StadiumOrArena Store TattooParlor TelevisionStation TennisComplex TireShop TouristInformationCenter ToyStore TravelAgency VeterinaryCare WholesaleStore Winery",
)
subtypes(
  "WebPage",
  "AboutPage CheckoutPage CollectionPage ContactPage ItemPage MedicalWebPage ProfilePage QAPage RealEstateListing SearchResultsPage",
)

const ALL_TYPE_NAMES = [...Object.keys(SPECS), ...Object.keys(SUBTYPE_OF)]

// Other real schema.org types seen on sites. Not checked in depth (an
// info note, not an error), so real markup such as a Blog index isn't
// rejected; anything outside these lists is treated as a typo.
const OTHER_SCHEMA_TYPES = new Set(
  words(
    "Thing CreativeWork Blog ItemList Collection CreativeWorkSeries Periodical PublicationIssue Book Chapter Course CourseInstance Dataset DataCatalog DefinedTerm DefinedTermSet Event BusinessEvent EducationEvent SocialEvent Festival Recipe VideoObject AudioObject MediaObject Clip Episode PodcastEpisode PodcastSeries Movie MusicAlbum MusicRecording Game Quiz LearningResource JobPosting Occupation EducationalOccupationalCredential Place TouristAttraction Residence Accommodation Vehicle Car ClaimReview EmployerAggregateRating MedicalCondition Drug SpecialAnnouncement Menu MenuItem Trip Flight Action ReadAction ViewAction WatchAction BuyAction OrderAction CommunicateAction DigitalDocument Map Photograph Poster Presentation Message EmailMessage Comment Conversation ProductGroup ProductModel IndividualProduct SomeProducts MerchantReturnPolicy OfferShippingDetails PriceSpecification UnitPriceSpecification PropertyValue QuantitativeValue MonetaryAmount Audience Language Country State City AdministrativeArea VirtualLocation",
  ),
)

// Nested objects expected under a property, whatever the parent type.
const ORG_OR_PERSON = ["Organization", "Person"]
const GENERIC_SLOTS: Record<string, Slot> = {
  offers: { types: ["Offer", "AggregateOffer"] },
  aggregateRating: { types: ["AggregateRating"] },
  review: { types: ["Review"] },
  reviewRating: { types: ["Rating"] },
  acceptedAnswer: { types: ["Answer"] },
  suggestedAnswer: { types: ["Answer"] },
  address: {
    types: ["PostalAddress"],
    stringOk:
      "address is plain text; a PostalAddress object (streetAddress, addressLocality, postalCode, addressCountry) is what Google's local results read.",
  },
  contactPoint: { types: ["ContactPoint"] },
  geo: { types: ["GeoCoordinates"] },
  openingHoursSpecification: { types: ["OpeningHoursSpecification"] },
  image: { types: ["ImageObject"], quiet: true, stringOk: true },
  logo: { types: ["ImageObject"], quiet: true, stringOk: true },
  mainEntityOfPage: { types: ["WebPage"], quiet: true, stringOk: true },
  author: {
    types: ORG_OR_PERSON,
    stringOk:
      'author is a plain name; Google\'s Article guide asks for a Person or Organization object ({"@type": "Person", "name": …, "url": …}).',
  },
  publisher: {
    types: ORG_OR_PERSON,
    stringOk: 'publisher is plain text; use an Organization object or an {"@id": …} reference to your Organization node.',
  },
  provider: {
    types: ORG_OR_PERSON,
    stringOk: 'provider is plain text; use an Organization object or an {"@id": …} reference to your Organization node.',
  },
  creator: { types: ORG_OR_PERSON, stringOk: "creator is plain text; a Person or Organization object is clearer." },
  brand: { types: ["Brand", "Organization"], stringOk: 'brand is plain text; use {"@type": "Brand", "name": …}.' },
  manufacturer: { types: ["Organization"], stringOk: "manufacturer is plain text; an Organization object is clearer." },
}

// Value shapes checked on any node that has the property.
const GLOBAL_KINDS: Record<string, Kind> = {
  name: "text",
  headline: "text",
  description: "text",
  text: "text",
  url: "url",
  image: "url",
  logo: "url",
  photo: "url",
  screenshot: "url",
  thumbnailUrl: "url",
  contentUrl: "url",
  downloadUrl: "url",
  installUrl: "url",
  hasMap: "url",
  mainEntityOfPage: "url",
  sameAs: "urlList",
  datePublished: "date",
  dateModified: "date",
  dateCreated: "date",
  uploadDate: "date",
  foundingDate: "date",
  birthDate: "date",
  releaseDate: "date",
  validFrom: "date",
  validThrough: "date",
  priceValidUntil: "date",
  totalTime: "duration",
  prepTime: "duration",
  cookTime: "duration",
  performTime: "duration",
  timeRequired: "duration",
  duration: "duration",
  availability: "availability",
  itemCondition: "itemCondition",
  priceCurrency: "currency",
  currency: "currency",
  price: "price",
  lowPrice: "price",
  highPrice: "price",
  position: "integer",
  ratingCount: "integer",
  reviewCount: "integer",
  offerCount: "integer",
  ratingValue: "number",
  bestRating: "number",
  worstRating: "number",
  latitude: "number",
  longitude: "number",
}

export const AVAILABILITY_VALUES = [
  "InStock",
  "OutOfStock",
  "PreOrder",
  "PreSale",
  "BackOrder",
  "Discontinued",
  "SoldOut",
  "LimitedAvailability",
  "InStoreOnly",
  "OnlineOnly",
  "MadeToOrder",
  "Reserved",
] as const
export const ITEM_CONDITION_VALUES = ["NewCondition", "UsedCondition", "RefurbishedCondition", "DamagedCondition"] as const

export type ValidationIssue = {
  severity: "error" | "warning" | "info"
  // Property path, e.g. "mainEntity[0].acceptedAnswer.text" or
  // "@graph[2].url".
  property?: string
  message: string
}

export type ValidationResult = {
  valid: boolean
  // The first top-level (or @graph) node's type, as the rules it was
  // checked against (NewsArticle → Article).
  type: ValidatedSchemaType | null
  issues: ValidationIssue[]
  // Suggestions are pure hints — optional properties worth adding, each
  // with the reason. They never make valid=false.
  suggestions: string[]
  // Every top-level / @graph @type that was checked, as written.
  checked_types?: string[]
}

export type ValidateOptions = {
  // Only these @type values may appear as top-level (or @graph) nodes,
  // e.g. what a wp_set_*_schema endpoint accepts. With this set, @type
  // arrays and @graph wrappers are errors too (the WP plugin stores one
  // single-typed object per entry).
  allowedTypes?: readonly string[]
  // The payload is one node lifted out of a page's @graph (the crawl
  // validates them one by one): judged as a graph node, so an ImageObject
  // or WebPage that a graph references by @id isn't told it "usually isn't
  // used on its own".
  asGraphNode?: boolean
}

const MAX_ISSUES = 200
const MAX_DEPTH = 12

type Ctx = {
  issues: ValidationIssue[]
  suggestions: string[]
  checkedTypes: string[]
  firstType: ValidatedSchemaType | null
  allowed: Set<string> | null
}

type Mode = "top" | "graph" | "nested"

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function present(v: unknown): boolean {
  if (v === undefined || v === null) return false
  if (typeof v === "string") return v.trim() !== ""
  if (Array.isArray(v)) return v.length > 0
  return true
}

function join(path: string, key: string | number): string {
  if (typeof key === "number") return `${path}[${key}]`
  return path ? `${path}.${key}` : key
}

function clip(s: string, n = 80): string {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

function push(ctx: Ctx, severity: ValidationIssue["severity"], property: string | undefined, message: string): void {
  if (ctx.issues.length >= MAX_ISSUES) return
  ctx.issues.push(property ? { severity, property, message } : { severity, message })
}

const FILE_EXT_TLDS = new Set(words("png jpg jpeg gif svg webp avif ico bmp pdf htm html php asp aspx jsp js css json xml txt mp4 webm"))

function isRealHost(host: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true
  const labels = host.split(".")
  if (labels.length < 2 || labels.some((l) => !l)) return false
  const tld = labels[labels.length - 1].toLowerCase()
  if (FILE_EXT_TLDS.has(tld)) return false
  return /^[a-z]{2,63}$/.test(tld) || /^xn--[a-z0-9-]+$/.test(tld)
}

// Why `v` isn't an absolute http(s) URL with a real domain, or null when
// it is. Catches what a lenient `new URL()` lets through: relative paths,
// @handles, "https://pricing" (no dot in the host) and "https://@handle"
// (parsed as user info).
export function urlProblem(v: unknown): string | null {
  if (typeof v !== "string") return "should be a URL string"
  const s = v.trim()
  if (!s) return "is empty"
  if (s.startsWith("@")) {
    return `'${clip(s)}' is a handle, not a URL — use the full profile URL (e.g. https://x.com/${s.slice(1)})`
  }
  if (/^\/(?!\/)/.test(s)) return `'${clip(s)}' is a relative path — use an absolute URL (https://your-domain${clip(s)})`
  if (!/^https?:\/\//i.test(s)) {
    return /^[a-z][a-z0-9+-]*:/i.test(s)
      ? `'${clip(s)}' must be an http(s) URL`
      : `'${clip(s)}' is not an absolute URL — start it with https://`
  }
  const authority = s.replace(/^https?:\/\//i, "").split(/[/?#]/, 1)[0]
  if (authority.includes("@")) {
    return `'${clip(s)}' has an '@' before the host, so the host is wrong — use the full profile URL instead of a handle`
  }
  let host: string
  try {
    host = new URL(s).hostname
  } catch {
    return `'${clip(s)}' is not a valid URL`
  }
  if (!isRealHost(host)) {
    return `'${clip(s)}' has no real domain (host '${host}') — a relative path, file name or handle was probably turned into a URL`
  }
  return null
}

export function looksLikeUrl(v: unknown): boolean {
  return urlProblem(v) === null
}

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/
const ISO_DURATION_RE =
  /^P(?!$)(\d+(\.\d+)?Y)?(\d+(\.\d+)?M)?(\d+(\.\d+)?W)?(\d+(\.\d+)?D)?(T(?=\d)(\d+(\.\d+)?H)?(\d+(\.\d+)?M)?(\d+(\.\d+)?S)?)?$/

export function isIsoDuration(v: unknown): boolean {
  return typeof v === "string" && ISO_DURATION_RE.test(v.trim())
}

// The enum name ("InStock") when `raw` names one of `values`, written as
// an http or https schema.org URL or a bare name, ignoring case.
export function schemaEnumName(raw: string, values: readonly string[]): string | null {
  const bare = raw.trim().replace(/^(?:https?:\/\/)?(?:www\.)?schema\.org\//i, "")
  return values.find((v) => v.toLowerCase() === bare.toLowerCase()) ?? null
}

// Optimal-string-alignment edit distance (a swap of two letters counts 1).
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }
  return d[a.length][b.length]
}

// The candidate `word` was most likely meant to be: a case-insensitive
// match, or one within 2 edits (1 for short words). Null when none is close.
export function closestMatch(word: string, candidates: Iterable<string>): string | null {
  const lower = word.toLowerCase()
  let best: string | null = null
  let bestDistance = Infinity
  for (const c of candidates) {
    if (c.toLowerCase() === lower) return c
    const max = Math.min(word.length, c.length) <= 4 ? 1 : 2
    if (Math.abs(c.length - word.length) > max) continue
    const dist = editDistance(lower, c.toLowerCase())
    if (dist <= max && dist < bestDistance) {
      best = c
      bestDistance = dist
    }
  }
  return best
}

// The rules a @type is checked with ("Plumber" → "LocalBusiness"), or null.
export function schemaTypeFor(type: string): string | null {
  if (Object.prototype.hasOwnProperty.call(SPECS, type)) return type
  return SUBTYPE_OF[type] ?? null
}

// Every property validate_schema knows for a type (subtypes resolve to
// their parent), or null for a type it doesn't check.
export function knownPropertiesFor(type: string): ReadonlySet<string> | null {
  const spec = schemaTypeFor(type)
  return spec ? SPECS[spec].known : null
}

// The value shape validate_schema expects for a property, if it checks one.
export function propertyKind(prop: string): Kind | null {
  return GLOBAL_KINDS[prop] ?? null
}

function isSchemaOrgIri(v: unknown): boolean {
  return typeof v === "string" && /^https?:\/\/schema\.org\/?$/i.test(v.trim())
}

function isSchemaOrgContext(v: unknown): boolean {
  if (isSchemaOrgIri(v)) return true
  if (Array.isArray(v)) return v.some(isSchemaOrgContext)
  if (isPlainObject(v)) return isSchemaOrgIri(v["@vocab"])
  return false
}

function checkContext(value: unknown, path: string, ctx: Ctx): void {
  const prop = join(path, "@context")
  if (value === undefined || value === null || value === "") {
    push(
      ctx,
      "error",
      prop,
      `@context is missing — add "@context": "https://schema.org", or parsers won't read these properties as schema.org terms.`,
    )
    return
  }
  if (!isSchemaOrgContext(value)) {
    push(ctx, "error", prop, `@context ${clip(JSON.stringify(value))} isn't schema.org — use "https://schema.org".`)
  }
}

function checkId(id: unknown, prop: string, ctx: Ctx): void {
  if (typeof id !== "string" || !id.trim()) {
    push(ctx, "error", prop, `${prop} must be a non-empty string (an absolute URL such as https://example.com/#organization).`)
    return
  }
  if (id.startsWith("_:")) return
  if (/^https?:\/\//i.test(id)) {
    const problem = urlProblem(id)
    if (problem) push(ctx, "warning", prop, `${prop} ${problem}.`)
    return
  }
  push(
    ctx,
    "warning",
    prop,
    `${prop} '${clip(id)}' is relative — use an absolute @id (e.g. https://example.com/#organization) so every page points at the same node.`,
  )
}

function checkUrlValue(value: unknown, prop: string, ctx: Ctx): void {
  if (isPlainObject(value)) return // checked as a nested node
  const problem = urlProblem(value)
  if (problem) push(ctx, "error", prop, `${prop} ${problem}.`)
}

function checkKind(value: unknown, kind: Kind, prop: string, ctx: Ctx): void {
  switch (kind) {
    case "text":
      if (typeof value !== "string" && !(Array.isArray(value) && value.every((v) => typeof v === "string"))) {
        push(ctx, "error", prop, `${prop} should be text.`)
      }
      return
    case "url":
      if (Array.isArray(value)) value.forEach((v, i) => checkUrlValue(v, `${prop}[${i}]`, ctx))
      else checkUrlValue(value, prop, ctx)
      return
    case "urlList":
      if (typeof value === "string") {
        push(
          ctx,
          "warning",
          prop,
          `${prop} is a single string; it's valid, but an array (["https://…", "https://…"]) is the usual form and easier to extend.`,
        )
        checkUrlValue(value, prop, ctx)
      } else if (Array.isArray(value)) {
        value.forEach((v, i) => {
          const problem = urlProblem(v)
          if (problem) push(ctx, "error", `${prop}[${i}]`, `${prop}[${i}] ${problem}.`)
        })
      } else {
        push(ctx, "error", prop, `${prop} should be an array of profile URLs.`)
      }
      return
    case "date":
      if (typeof value !== "string" || !ISO_DATE_RE.test(value.trim())) {
        push(ctx, "error", prop, `${prop} should be an ISO 8601 date or datetime (e.g. 2026-09-29 or 2026-09-29T10:00:00Z).`)
      }
      return
    case "duration":
      if (!isIsoDuration(value)) {
        const shown = typeof value === "string" ? ` '${clip(value)}'` : ""
        push(ctx, "error", prop, `${prop}${shown} should be an ISO 8601 duration like PT15M or PT1H30M.`)
      }
      return
    case "price":
      if (typeof value === "number") {
        if (!(value >= 0)) push(ctx, "error", prop, `${prop} can't be negative.`)
      } else if (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value.trim())) {
        push(
          ctx,
          "error",
          prop,
          `${prop} ${typeof value === "string" ? `'${clip(value)}' ` : ""}should be a plain number like 49.99 — no currency symbol or thousands separator (use 0 for free).`,
        )
      }
      return
    case "currency":
      if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value.trim())) {
        push(ctx, "error", prop, `${prop} should be a 3-letter ISO 4217 code such as USD or EUR.`)
      } else if (value.trim() !== value.trim().toUpperCase()) {
        push(ctx, "warning", prop, `${prop} '${value}' should be upper case (${value.trim().toUpperCase()}).`)
      }
      return
    case "integer":
      if (typeof value === "number" && Number.isInteger(value)) return
      if (typeof value === "string" && /^\d+$/.test(value.trim())) {
        push(ctx, "warning", prop, `${prop} should be a number, not a string ("${value}" → ${value.trim()}).`)
        return
      }
      push(ctx, "error", prop, `${prop} should be a whole number.`)
      return
    case "number":
      if (typeof value === "number") return
      if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return
      push(ctx, "error", prop, `${prop} should be a number.`)
      return
    case "availability":
    case "itemCondition": {
      const values: readonly string[] = kind === "availability" ? AVAILABILITY_VALUES : ITEM_CONDITION_VALUES
      const enumName = kind === "availability" ? "ItemAvailability" : "OfferItemCondition"
      if (typeof value !== "string") {
        push(ctx, "error", prop, `${prop} should be a schema.org URL like https://schema.org/${values[0]}.`)
        return
      }
      const m = value.trim().match(/^(https?:\/\/(?:www\.)?schema\.org\/)?(.*)$/i)
      const prefix = m?.[1] ?? ""
      const bare = m?.[2] ?? ""
      if (values.includes(bare) && (!prefix || /^https?:\/\/schema\.org\/$/i.test(prefix))) {
        if (!prefix) {
          push(ctx, "warning", prop, `${prop} '${value}' works in most parsers, but the documented form is https://schema.org/${bare}.`)
        }
        return
      }
      const near = schemaEnumName(value, values)
      push(
        ctx,
        "error",
        prop,
        `${prop} '${clip(value)}' isn't a schema.org ${enumName} value${near ? ` — did you mean https://schema.org/${near}?` : "."} Use https://schema.org/ followed by one of: ${values.join(", ")}.`,
      )
      return
    }
  }
}

export function validateSchema(payload: unknown, opts: ValidateOptions = {}): ValidationResult {
  const ctx: Ctx = {
    issues: [],
    suggestions: [],
    checkedTypes: [],
    firstType: null,
    allowed: opts.allowedTypes ? new Set(opts.allowedTypes) : null,
  }

  if (Array.isArray(payload) && payload.length > 0 && !ctx.allowed) {
    payload.forEach((p, i) => validateRoot(p, `[${i}]`, ctx))
  } else {
    validateRoot(payload, "", ctx, opts.asGraphNode === true)
  }

  const valid = !ctx.issues.some((i) => i.severity === "error")
  return {
    valid,
    type: ctx.firstType,
    issues: ctx.issues,
    suggestions: [...new Set(ctx.suggestions)],
    checked_types: ctx.checkedTypes,
  }
}

function validateRoot(payload: unknown, path: string, ctx: Ctx, asGraphNode = false): void {
  if (!isPlainObject(payload)) {
    push(ctx, "error", path || undefined, "Schema must be a JSON-LD object.")
    return
  }
  checkContext(payload["@context"], path, ctx)

  const graph = payload["@graph"]
  if (graph === undefined) {
    validateNode(payload, path, ctx, asGraphNode ? "graph" : "top", 0)
    return
  }
  const graphPath = join(path, "@graph")
  if (ctx.allowed) {
    push(ctx, "error", graphPath, "@graph wrappers can't be written here — pass each node as its own object.")
  }
  if (!Array.isArray(graph) || graph.length === 0) {
    push(ctx, "error", graphPath, "@graph must be a non-empty array of nodes.")
    return
  }
  graph.forEach((node, i) => {
    const p = join(graphPath, i)
    if (isPlainObject(node)) validateNode(node, p, ctx, "graph", 0)
    else push(ctx, "error", p, `${p} must be an object.`)
  })
}

function validateNode(
  node: Record<string, unknown>,
  path: string,
  ctx: Ctx,
  mode: Mode,
  depth: number,
  slot?: Slot,
  parentSpec?: string,
  pos?: { index: number; count: number },
  parentNode?: Record<string, unknown>,
): void {
  if (depth > MAX_DEPTH) return
  const at = (prop: string) => join(path, prop)
  const top = mode !== "nested"

  if (node["@id"] !== undefined) checkId(node["@id"], at("@id"), ctx)
  const isRef =
    node["@id"] !== undefined && Object.keys(node).every((k) => k === "@id" || k === "@type" || k === "@context")
  // A bare {"@id": …} points at a node defined elsewhere on the page.
  if (isRef && mode === "nested") return

  // ── @type ──
  const rawType = node["@type"]
  let typeNames: string[] = []
  if (typeof rawType === "string") typeNames = [rawType]
  else if (Array.isArray(rawType) && rawType.length > 0 && rawType.every((t) => typeof t === "string")) {
    typeNames = rawType as string[]
  } else if (rawType !== undefined) {
    push(ctx, "error", at("@type"), `${at("@type")} must be a string or an array of strings.`)
  }

  if (top && ctx.allowed) {
    if (typeof rawType !== "string") {
      push(ctx, "error", at("@type"), `${at("@type")} must be a single type string here.`)
    } else if (!ctx.allowed.has(rawType)) {
      push(ctx, "error", at("@type"), `@type '${rawType}' can't be written here (allowed: ${[...ctx.allowed].join(", ")}).`)
    }
  }

  let specName: string | null = null
  for (const t of typeNames) {
    specName = schemaTypeFor(t)
    if (specName) break
  }

  if (!specName) {
    const written = typeNames[0]
    const otherType = typeNames.find((t) => OTHER_SCHEMA_TYPES.has(t))
    const guess = written && !otherType ? closestMatch(written, ALL_TYPE_NAMES) : null
    if (otherType) {
      if (top) {
        push(
          ctx,
          "info",
          at("@type"),
          `@type '${otherType}' is a schema.org type AuditAE doesn't check in depth; only @context, URLs, dates and nested items were validated.`,
        )
      }
    } else if (!written) {
      if (mode === "top") {
        push(ctx, "error", at("@type"), `@type is missing — use one of: ${TOP_LEVEL_TYPES.join(", ")}.`)
      } else if (mode === "graph") {
        if (isRef) return
        push(ctx, "warning", at("@type"), `${path} has no @type, so engines can't tell what it describes.`)
      } else if (slot && node["@id"] === undefined) {
        // (With an @id, the type lives on the node it points at — Yoast's
        // author: {name, @id} — so only its values are checked.)
        specName = slot.types[0]
        if (slot.typeRequired) {
          push(ctx, "error", at("@type"), `${at("@type")} is missing — Google needs "@type": "${slot.types.join('" or "')}" here.`)
        } else if (!slot.quiet) {
          push(
            ctx,
            "warning",
            at("@type"),
            `${path} has no @type — add "@type": "${slot.types.join('" or "')}" so parsers know what it is.`,
          )
        }
      }
    } else if (guess) {
      // A case or spelling slip: say so, then keep validating as the type
      // they meant so every other problem shows up in the same pass.
      const severity = mode === "top" || slot?.typeRequired ? "error" : "warning"
      push(
        ctx,
        severity,
        at("@type"),
        `@type '${written}' isn't a schema.org type — did you mean '${guess}'? (@type values are case-sensitive.)`,
      )
      specName = schemaTypeFor(guess)
    } else if (mode === "top") {
      push(ctx, "error", at("@type"), `@type '${written}' isn't a type this validator checks. Use one of: ${TOP_LEVEL_TYPES.join(", ")}.`)
    } else if (mode === "graph") {
      push(ctx, "info", at("@type"), `${path} (@type '${written}') isn't a type AuditAE checks; only its URLs and dates were validated.`)
    } else if (slot?.typeRequired) {
      push(ctx, "error", at("@type"), `${at("@type")} is '${written}' — expected ${slot.types.join(" or ")}.`)
      specName = slot.types[0]
    }
  } else if (slot?.typeRequired && !slot.types.includes(specName)) {
    push(ctx, "error", at("@type"), `${at("@type")} is '${typeNames[0]}' — expected ${slot.types.join(" or ")}.`)
  }

  if (top && specName) {
    ctx.checkedTypes.push(typeNames[0] ?? specName)
    if (mode === "top" && !TOP_LEVEL_TYPES.includes(specName as ValidatedSchemaType)) {
      push(
        ctx,
        "warning",
        at("@type"),
        `@type '${typeNames[0] ?? specName}' usually isn't used on its own — engines read it nested inside the node it belongs to (e.g. an Offer inside a Product).`,
      )
    }
    if (!ctx.firstType && TOP_LEVEL_TYPES.includes(specName as ValidatedSchemaType)) {
      ctx.firstType = specName as ValidatedSchemaType
    }
  }

  const spec = specName ? SPECS[specName] : null
  const displayType = typeNames.find((t) => schemaTypeFor(t) === specName) ?? specName ?? ""
  const label = (prop: string) => (mode === "top" && !path ? `${displayType}.${prop}` : at(prop))

  if (spec && specName) {
    // ── Required properties ──
    // A ListItem's rules are its list's: Google's breadcrumb guide for a
    // BreadcrumbList, its carousel guide (position, and url or item) for an
    // ItemList or anything else.
    // A plain ItemList of names (no item links to a page or carries a
    // Course, Recipe, Product…) isn't a carousel: nothing is required of it.
    const breadcrumb = specName !== "ListItem" || parentSpec === "BreadcrumbList"
    const carousel = !breadcrumb && isCarouselList(parentNode)
    const required = breadcrumb ? spec.required : carousel ? LIST_ITEM_REQUIRED : {}
    for (const [prop, why] of Object.entries(required ?? {})) {
      // A nested entity (e.g. an article's publisher) only needs a name.
      if (!top && spec.kind === "entity" && prop !== "name") continue
      if (present(node[prop]) || satisfiedElsewhere(specName, prop, node, pos)) continue
      push(ctx, breadcrumb ? "error" : "warning", at(prop), `${label(prop)} is missing — ${why}`)
    }
    if (carousel && !present(node.url) && !present(node.item)) {
      push(ctx, "warning", at("url"), `${label("url")} (or item) is missing — Google's carousel guide needs each ListItem's page URL, or the full item.`)
    }
    for (const group of spec.anyOf ?? []) {
      if (group.topOnly && !top) continue
      if (group.onlyUnder && !(parentSpec && group.onlyUnder.includes(parentSpec))) continue
      if (group.props.some((p) => present(node[p]))) continue
      push(
        ctx,
        "error",
        at(group.props[0]),
        `${label(group.props[0])} (or ${group.props.slice(1).join(" / ")}) is missing — ${group.why}`,
      )
    }

    // ── Recommended properties (as suggestions) ──
    if (top || spec.kind === "part") {
      for (const rec of spec.recommended ?? []) {
        if (rec.onlyUnder && !(parentSpec && rec.onlyUnder.includes(parentSpec))) continue
        if (rec.props.some((p) => present(node[p]))) continue
        const name = rec.props.length > 1 ? `${label(rec.props[0])} (or ${rec.props.slice(1).join(" / ")})` : label(rec.props[0])
        ctx.suggestions.push(`Add ${name} — ${rec.why}`)
      }
    }

    typeSpecificChecks(specName, node, path, ctx, mode, label, parentSpec)

    // ── Unknown / misspelled properties ──
    for (const prop of Object.keys(node)) {
      if (prop.startsWith("@") || spec.known.has(prop)) continue
      const guess = closestMatch(prop, spec.known)
      if (guess) {
        push(
          ctx,
          "warning",
          at(prop),
          `${label(prop)} isn't a ${displayType} property — did you mean '${guess}'? Engines ignore properties they don't recognize.`,
        )
      } else {
        // A misspelling of a property of another type ("adress" on a
        // Service) is still a misspelling: a warning, with the fix.
        const elsewhere = closestMatch(prop, allKnownProperties())
        if (elsewhere && elsewhere !== prop) {
          push(
            ctx,
            "warning",
            at(prop),
            `${label(prop)} isn't a schema.org property — did you mean '${elsewhere}'? (Check that ${displayType} takes it: https://schema.org/${displayType}.)`,
          )
        } else {
          push(
            ctx,
            "info",
            at(prop),
            `${label(prop)} isn't a property AuditAE knows for ${displayType}; engines may ignore it (see https://schema.org/${displayType}).`,
          )
        }
      }
    }
  }

  // ── Value shapes ──
  for (const [prop, value] of Object.entries(node)) {
    if (prop.startsWith("@") || value === null || value === undefined) continue
    const kind = GLOBAL_KINDS[prop]
    if (kind) checkKind(value, kind, at(prop), ctx)
  }

  // ── Nested nodes ──
  for (const [prop, value] of Object.entries(node)) {
    if (prop.startsWith("@") || value === null || value === undefined) continue
    const childSlot = spec?.slots?.[prop] ?? GENERIC_SLOTS[prop]
    const list = Array.isArray(value) ? value : [value]
    list.forEach((v, i) => {
      const p = Array.isArray(value) ? join(at(prop), i) : at(prop)
      if (isPlainObject(v)) {
        validateNode(v, p, ctx, "nested", depth + 1, childSlot, specName ?? undefined, { index: i, count: list.length }, node)
        return
      }
      if (!childSlot || v === null || v === undefined) return
      if (typeof v === "string") {
        if (childSlot.stringOk === true) return
        if (typeof childSlot.stringOk === "string") push(ctx, "warning", p, `${p}: ${slotTextFor(prop, specName, childSlot.stringOk)}`)
        else push(ctx, "error", p, `${p} should be a ${childSlot.types[0]} object, not text.`)
        return
      }
      push(ctx, "error", p, `${p} should be a ${childSlot.types[0]} object.`)
    })
  }
}

// The types Google's carousel guide (and the product / course lists that
// follow it) shows as rich-result cards from an ItemList.
const CAROUSEL_ITEM_TYPES = new Set(["Course", "Movie", "Recipe", "Restaurant", "Product", "ProductGroup", "Event", "LocalBusiness", "FoodEstablishment", "SoftwareApplication", "Book", "Article", "NewsArticle", "BlogPosting", "VideoObject"])

/**
 * An ItemList Google could show as a carousel: one of its ListItems links
 * to a page (url, or item as a URL / an object with @id or url) or carries
 * a carousel type (a Course, Recipe, Product…). A list of names only — a
 * table of contents, a set of features — isn't one, so the carousel
 * guide's position and URL rules don't apply to it.
 */
export function isCarouselList(list: Record<string, unknown> | undefined): boolean {
  if (!list) return false
  const raw = list.itemListElement
  const items = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]
  return items.some((li) => {
    if (typeof li === "string") return looksLikeUrl(li)
    if (!isPlainObject(li)) return false
    if (present(li.url)) return true
    const item = li.item
    if (typeof item === "string") return looksLikeUrl(item)
    if (!isPlainObject(item)) return false
    const types = Array.isArray(item["@type"]) ? item["@type"] : [item["@type"]]
    return present(item.url) || looksLikeUrl(item["@id"]) || types.some((t) => typeof t === "string" && CAROUSEL_ITEM_TYPES.has(t))
  })
}

/** A ListItem in a carousel candidate ItemList (isCarouselList): Google's carousel guide. */
const LIST_ITEM_REQUIRED: Record<string, string> = {
  position: "Google's carousel guide requires it: the item's place in the list, 1, 2, 3…",
}

let ALL_KNOWN: Set<string> | null = null
/** Every property any checked type knows: the "did you mean" fallback for a misspelling. */
function allKnownProperties(): Set<string> {
  if (!ALL_KNOWN) {
    ALL_KNOWN = new Set<string>()
    for (const spec of Object.values(SPECS)) for (const p of spec.known) ALL_KNOWN.add(p)
  }
  return ALL_KNOWN
}

const ARTICLE_SPECS = new Set(["Article", "BlogPosting"])

/** A plain-text value's warning, worded for the node it's on (author on a Review cites the review snippet guide). */
function slotTextFor(prop: string, parentSpec: string | null, text: string): string {
  if (prop !== "author" || (parentSpec && ARTICLE_SPECS.has(parentSpec))) return text
  if (parentSpec === "Review") {
    return 'author is a plain name; Google\'s review snippet guide asks for a Person or Organization object ({"@type": "Person", "name": …}).'
  }
  return 'author is a plain name; a Person or Organization object ({"@type": "Person", "name": …, "url": …}) is what engines read.'
}

// Required-property exceptions that depend on the rest of the node.
function satisfiedElsewhere(
  specName: string,
  prop: string,
  node: Record<string, unknown>,
  pos?: { index: number; count: number },
): boolean {
  if (specName === "ListItem") {
    // The crumb's label may live on the item object instead.
    if (prop === "name") return isPlainObject(node.item) && present(node.item.name)
    // Google lets the last crumb (the current page) omit its URL.
    if (prop === "item") return !!pos && pos.index === pos.count - 1
  }
  // A step can group HowToDirection / HowToTip items instead of text.
  if (specName === "HowToStep" && prop === "text") return present(node.itemListElement)
  return false
}

function typeSpecificChecks(
  specName: string,
  node: Record<string, unknown>,
  path: string,
  ctx: Ctx,
  mode: Mode,
  label: (prop: string) => string,
  parentSpec?: string,
): void {
  const at = (prop: string) => join(path, prop)
  const top = mode !== "nested"
  switch (specName) {
    case "SoftwareApplication": {
      if (!top) return
      const hasOffers = present(node.offers)
      const hasRating = present(node.aggregateRating) || present(node.review)
      if (!hasOffers && !hasRating) {
        ctx.suggestions.push(
          "Optional — Google's Software App rich result needs offers (with a price) plus a genuine aggregateRating or review. Add them only if they're real; without them this is still valid markup.",
        )
      } else if (hasOffers && !hasRating) {
        ctx.suggestions.push(
          `Optional — Google's Software App rich result also needs a genuine aggregateRating or review; without one the offer is fine but that rich result won't show.`,
        )
      }
      return
    }
    case "WebSite": {
      const actions = Array.isArray(node.potentialAction) ? node.potentialAction : [node.potentialAction]
      if (actions.some((a) => isPlainObject(a) && a["@type"] === "SearchAction")) {
        push(
          ctx,
          "info",
          at("potentialAction"),
          "Google retired the sitelinks search box in November 2024, so this SearchAction no longer earns a rich result. It's harmless to keep.",
        )
      }
      return
    }
    case "FAQPage":
      if (top) {
        push(
          ctx,
          "info",
          at("@type"),
          "Since August 2023 Google shows FAQ rich results only for well-known, authoritative government and health sites. The markup is still valid and helps AI engines lift the answers, but most sites won't get the Google rich result.",
        )
      }
      return
    case "HowTo":
      if (top) {
        push(
          ctx,
          "info",
          at("@type"),
          "Google stopped showing HowTo rich results in 2023. The markup is still valid and helps AI engines parse the steps, but it won't earn a Google rich result.",
        )
      }
      return
    case "BreadcrumbList": {
      const els = Array.isArray(node.itemListElement) ? node.itemListElement : []
      const positions = els.map((e) => (isPlainObject(e) ? Number(e.position) : NaN))
      if (els.length > 0 && positions.every((n) => Number.isFinite(n)) && positions.some((n, i) => n !== i + 1)) {
        push(
          ctx,
          "warning",
          at("itemListElement"),
          `${label("itemListElement")} positions should run 1, 2, 3… in trail order (got ${positions.join(", ")}).`,
        )
      }
      return
    }
    case "ListItem": {
      const item = node.item
      if (item === undefined || item === null) return
      // In an ItemList, item may be the whole thing (a Recipe, a Product)
      // with no URL of its own; only a crumb must be a URL.
      if (parentSpec !== "BreadcrumbList") {
        if (typeof item === "string") {
          const problem = urlProblem(item)
          if (problem) push(ctx, "error", at("item"), `${at("item")} ${problem}.`)
        }
        return
      }
      if (typeof item === "string") {
        const problem = urlProblem(item)
        if (problem) push(ctx, "error", at("item"), `${at("item")} ${problem}.`)
      } else if (isPlainObject(item)) {
        const ref = item["@id"] ?? item.url
        const problem = ref === undefined ? "has neither @id nor url" : urlProblem(ref)
        if (problem) push(ctx, "error", at("item"), `${at("item")} needs the crumb's absolute URL in @id or url — ${problem}.`)
      } else {
        push(ctx, "error", at("item"), `${at("item")} should be the crumb's absolute URL.`)
      }
      return
    }
    case "AggregateRating":
    case "Rating": {
      const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN)
      const value = num(node.ratingValue)
      const best = node.bestRating === undefined ? 5 : num(node.bestRating)
      const worst = node.worstRating === undefined ? 1 : num(node.worstRating)
      const scale = `${node.worstRating === undefined ? "1 (the default worstRating)" : worst} to ${node.bestRating === undefined ? "5 (the default bestRating)" : best}`
      if (Number.isFinite(value) && Number.isFinite(best) && Number.isFinite(worst) && (value > best || value < worst)) {
        push(
          ctx,
          "error",
          at("ratingValue"),
          `${label("ratingValue")} is ${value}, outside the ${scale} scale — Google ignores ratings off their scale${node.bestRating === undefined ? "; set bestRating if it's out of 10 or 100" : ""}.`,
        )
      }
      if (specName === "AggregateRating") {
        for (const prop of ["ratingCount", "reviewCount"] as const) {
          if (node[prop] === undefined) continue
          const n = num(node[prop])
          if (Number.isFinite(n) && n <= 0) {
            push(ctx, "error", at(prop), `${label(prop)} is ${n} — Google needs at least one rating or review behind an aggregateRating; leave it out until there are real ones.`)
          }
        }
      }
      return
    }
    case "Offer":
      if (present(node.price) && !present(node.priceCurrency)) {
        push(ctx, "error", at("priceCurrency"), `${label("priceCurrency")} is missing — Google requires it whenever price is set (e.g. USD).`)
      }
      return
  }
}

export function listSupportedSchemaTypes(): ValidatedSchemaType[] {
  return [...TOP_LEVEL_TYPES]
}
