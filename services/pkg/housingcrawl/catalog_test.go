package housingcrawl

import "testing"

func TestCatalogTargets(t *testing.T) {
	if got, want := len(CatalogTargets), 500; got != want {
		t.Fatalf("len(CatalogTargets) = %d, want %d", got, want)
	}

	identities := make(map[[3]string]int, len(CatalogTargets))
	regionCodes := make(map[string]int, len(CatalogTargets))
	for i, target := range CatalogTargets {
		if target.Suburb == "" {
			t.Errorf("CatalogTargets[%d].Suburb is empty", i)
		}
		if target.Display == "" {
			t.Errorf("CatalogTargets[%d].Display is empty", i)
		}
		if target.Postcode == "" {
			t.Errorf("CatalogTargets[%d].Postcode is empty", i)
		}
		if target.State == "" {
			t.Errorf("CatalogTargets[%d].State is empty", i)
		}
		if target.Capital == "" {
			t.Errorf("CatalogTargets[%d].Capital is empty", i)
		}
		if target.Dwellings < 0 {
			t.Errorf("CatalogTargets[%d].Dwellings = %d, want nonnegative", i, target.Dwellings)
		}

		identity := [3]string{target.Suburb, target.State, target.Postcode}
		if previous, exists := identities[identity]; exists {
			t.Errorf("CatalogTargets[%d] and [%d] share suburb/state/postcode %v", previous, i, identity)
		}
		identities[identity] = i

		regionCode := target.RegionCode()
		if previous, exists := regionCodes[regionCode]; exists {
			t.Errorf("CatalogTargets[%d] and [%d] share region code %q", previous, i, regionCode)
		}
		regionCodes[regionCode] = i
	}

	if got, want := CatalogTargets[0], (Target{
		Suburb: "bondi", Display: "Bondi", Postcode: "2026", State: "NSW", Capital: "1GSYD", Dwellings: 4338,
	}); got != want {
		t.Errorf("first catalog target = %+v, want %+v", got, want)
	}
	if got, want := CatalogTargets[len(CatalogTargets)-1], (Target{
		Suburb: "north-perth", Display: "North Perth", Postcode: "6006", State: "WA", Capital: "5GPER", Dwellings: 4010,
	}); got != want {
		t.Errorf("last catalog target = %+v, want %+v", got, want)
	}

	var chatswood Target
	foundChatswood := false
	for _, target := range CatalogTargets {
		if target.Suburb == "chatswood" && target.State == "NSW" && target.Postcode == "2067" {
			chatswood = target
			foundChatswood = true
			break
		}
	}
	if !foundChatswood {
		t.Fatal("Chatswood is absent from CatalogTargets")
	}
	if got, want := chatswood, (Target{
		Suburb: "chatswood", Display: "Chatswood", Postcode: "2067", State: "NSW", Capital: "1GSYD", Dwellings: 10647,
	}); got != want {
		t.Errorf("Chatswood catalog target = %+v, want %+v", got, want)
	}
}
